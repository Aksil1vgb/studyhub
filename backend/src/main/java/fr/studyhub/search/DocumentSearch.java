package fr.studyhub.search;

import java.util.List;
import java.util.UUID;

import fr.studyhub.ai.Embedder;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

/** Recherche par le sens et par les mots dans les documents validés. */
@Service
public class DocumentSearch {

    /** Tous les documents si les deux sont nuls. */
    public record Scope(UUID courseId, UUID subjectId) {
    }

    private record Match(UUID documentId, UUID courseId, String title, String section, int pageStart, int pageEnd,
            String content, double similarity, boolean allWords) {

        Passage passage() {
            return new Passage(documentId, courseId, title, section, pageStart, pageEnd, content);
        }
    }

    private static final Logger log = LoggerFactory.getLogger(DocumentSearch.class);

    /** Forme demandée par le modèle pour une question. Un passage s'envoie sans rien devant. */
    private static final String QUERY =
            "Instruct: Given a student question, retrieve course passages that answer the question\nQuery:";

    /**
     * Chaque recherche classe ses 40 meilleurs passages, puis les deux rangs sont combinés (Reciprocal Rank Fusion) :
     * une distance et un score de mots ne se comparent pas directement. Le parcours est complet, sans index
     * approché : quelques milliers de passages se comparent en quelques millisecondes, sans en manquer.
     */
    private static final String SEARCH = """
            with scope as materialized (
                select c.id, c.search, c.embedding <=> :vector::vector as distance
                from chunk c
                join document_index i on i.version_id = c.version_id and i.model = :model
                join document_analysis a on a.version_id = c.version_id and a.state = 'VALIDATED' and a.revision = i.revision
                join document_version v on v.id = c.version_id
                join document d on d.id = v.document_id
                join course on course.id = d.course_id
                where d.owner_id = :owner
                  and (:course::uuid is null or d.course_id = :course) and (:subject::uuid is null or course.subject_id = :subject)
            ), words as (
                -- Un seul mot commun suffit pour proposer un passage : une question complète a rarement tous ses mots au même endroit.
                select replace(plainto_tsquery('french', :question)::text, ' & ', ' | ')::tsquery as any_word,
                       plainto_tsquery('french', :question) as all_words
            ), semantic as (
                select id, row_number() over (order by distance, id) as rank from scope order by distance, id limit 40
            ), keyword as (
                select id, row_number() over (order by ts_rank_cd(search, any_word) desc, id) as rank
                from scope, words where search @@ any_word order by rank limit 40
            )
            select d.id as document_id, d.course_id, d.title, c.section, c.page_start, c.page_end, c.content,
                   1 - scope.distance as similarity, c.search @@ words.all_words as all_words
            from semantic s full join keyword k on k.id = s.id
            join scope on scope.id = coalesce(s.id, k.id)
            join chunk c on c.id = scope.id
            join document_version v on v.id = c.version_id
            join document d on d.id = v.document_id
            cross join words
            order by coalesce(1.0 / (60 + s.rank), 0) + coalesce(1.0 / (60 + k.rank), 0) desc, scope.distance
            limit :limit
            """;

    private final Embedder embedder;
    private final IndexStore index;
    private final SearchProperties properties;
    private final JdbcClient jdbc;

    DocumentSearch(Embedder embedder, IndexStore index, SearchProperties properties, JdbcClient jdbc) {
        this.embedder = embedder;
        this.index = index;
        this.properties = properties;
        this.jdbc = jdbc;
    }

    /** Vrai si au moins un document du compte peut être utilisé. */
    public boolean isReady(UUID ownerId) {
        return !index.searchable(ownerId, embedder.model()).isEmpty();
    }

    /** Du plus utile au moins utile. Vide si aucun passage ne semble répondre. Bloque pendant le calcul. */
    public List<Passage> search(UUID ownerId, Scope scope, String question, int limit) {
        String vector = IndexStore.literal(embedder.embedQuestion(QUERY + question));
        List<Match> matches = jdbc.sql(SEARCH).param("vector", vector).param("model", embedder.model())
                .param("owner", ownerId).param("course", scope.courseId()).param("subject", scope.subjectId())
                .param("question", question).param("limit", limit).query(Match.class).list();
        double best = matches.stream().mapToDouble(Match::similarity).max().orElse(0);
        boolean allWords = matches.stream().anyMatch(Match::allWords);
        boolean found = best >= properties.minSimilarity() || allWords;
        // Sans le texte de la question : ces deux valeurs servent à régler le seuil.
        log.info("Recherche : {} passages, meilleure ressemblance {}, tous les mots : {}, retenu : {}", matches.size(),
                Math.round(best * 1000) / 1000.0, allWords, found);
        return found ? matches.stream().map(Match::passage).toList() : List.of();
    }
}
