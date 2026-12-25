package fr.studyhub.rag;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.UUID;

import fr.studyhub.PostgresConfig;
import fr.studyhub.ingestion.PdfPageExtractor.Page;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.transaction.support.TransactionTemplate;

@SpringBootTest
@Import(PostgresConfig.class)
class CourseSearchIT {

    @MockitoBean
    EmbeddingModel embeddings;
    @Autowired
    DocumentIndexer indexer;
    @Autowired
    CourseSearch search;
    @Autowired
    JdbcClient jdbc;
    @Autowired
    TransactionTemplate transaction;
    @Value("${spring.ai.ollama.embedding.model}")
    String configuredModel;

    record Fixture(UUID owner, UUID course, UUID version) {}

    @BeforeEach
    void vectors() {
        // Vecteur choisi par thème : « processus » et « ordonnanceur » sont proches, « contrat » est orthogonal
        when(embeddings.embed(anyList())).thenAnswer(call ->
                call.<List<String>>getArgument(0).stream().map(CourseSearchIT::vector).toList());
        when(embeddings.embed(anyString())).thenAnswer(call -> vector(call.getArgument(0)));
    }

    static float[] vector(String text) {
        var vector = new float[1024];
        vector[text.contains("contrat") ? 1 : 0] = 1;
        vector[2] = 0.1f;
        return vector;
    }

    @Test
    void le_modele_indexe_est_celui_configure() {
        assertThat(configuredModel).isEqualTo(DocumentIndexer.EMBEDDING_MODEL);
    }

    @Test
    void combine_sens_et_mots_exacts_et_garde_la_page() {
        var f = fixture();
        indexer.index(f.version(), List.of(new Page(7, "Le noyau envoie SIGCHLD au parent. Ce contrat est documenté.")));

        var found = search.search(f.owner(), f.course(), "SIGCHLD", 8);

        assertThat(found).hasSize(1);
        assertThat(found.getFirst().keywordMatch()).isTrue();
        assertThat(found.getFirst().similarity()).isLessThan(0.2);
        assertThat(found.getFirst().pageStart()).isEqualTo(7);
        assertThat(found.getFirst().documentName()).isEqualTo("cours.pdf");
        assertThat(search.search(f.owner(), f.course(), "l'ordonnanceur", 8).getFirst().keywordMatch()).isFalse();
    }

    @Test
    void ne_renvoie_jamais_le_fragment_d_un_autre_meme_identique() {
        var alice = fixture();
        var bob = fixture();
        indexer.index(alice.version(), List.of(new Page(1, "Texte commun sur les processus")));
        indexer.index(bob.version(), List.of(new Page(1, "Texte commun sur les processus")));

        assertThat(search.search(alice.owner(), alice.course(), "processus", 8)).hasSize(1);
        assertThat(search.search(alice.owner(), bob.course(), "processus", 8)).isEmpty();
    }

    @Test
    void reindexer_et_changer_de_version_ne_laisse_pas_de_doublon() {
        var f = fixture();
        var pages = List.of(new Page(1, "Un paragraphe sur les processus. ".repeat(200)));
        int first = indexer.index(f.version(), pages);
        assertThat(first).isGreaterThan(1);
        assertThat(indexer.index(f.version(), pages)).isEqualTo(first);
        assertThat(count(f)).isEqualTo(first);

        var second = UUID.randomUUID();
        jdbc.sql("""
                INSERT INTO document_version (id, document_id, number, media_type, sha256, storage_key)
                SELECT ?, document_id, 2, media_type, sha256, gen_random_uuid() FROM document_version WHERE id = ?
                """).params(second, f.version()).update();
        indexer.index(second, List.of(new Page(1, "Version corrigée")));
        assertThat(count(f)).isEqualTo(1);
    }

    @Test
    void l_index_hnsw_est_utilisable_par_la_requete() {
        var plan = transaction.execute(status -> {
            jdbc.sql("SET LOCAL enable_seqscan = off").update();
            jdbc.sql("SET LOCAL enable_bitmapscan = off").update();
            jdbc.sql("SET LOCAL enable_sort = off").update();
            return String.join("\n", jdbc.sql("EXPLAIN SELECT id FROM chunk ORDER BY embedding <=> CAST(? AS vector) LIMIT 40")
                    .param(ChunkStore.literal(vector("x"))).query(String.class).list());
        });
        assertThat(plan).contains("chunk_embedding_idx");
    }

    private int count(Fixture f) {
        return jdbc.sql("SELECT count(*) FROM chunk WHERE course_id = ?").param(f.course()).query(Integer.class).single();
    }

    private Fixture fixture() {
        var f = new Fixture(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID());
        var subject = UUID.randomUUID();
        var document = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, password_hash) VALUES (?, ?, 'x')").params(f.owner(), f.owner() + "@test.invalid").update();
        jdbc.sql("INSERT INTO subject (id, owner_id, name, created_at, version) VALUES (?, ?, 'S', now(), 0)").params(subject, f.owner()).update();
        jdbc.sql("INSERT INTO course (id, owner_id, subject_id, title) VALUES (?, ?, ?, 'C')").params(f.course(), f.owner(), subject).update();
        jdbc.sql("INSERT INTO document (id, owner_id, course_id, filename, role) VALUES (?, ?, ?, 'cours.pdf', 'COURSE')").params(document, f.owner(), f.course()).update();
        jdbc.sql("INSERT INTO document_version (id, document_id, number, media_type, sha256, storage_key) VALUES (?, ?, 1, 'application/pdf', repeat('a', 64), gen_random_uuid())").params(f.version(), document).update();
        return f;
    }
}
