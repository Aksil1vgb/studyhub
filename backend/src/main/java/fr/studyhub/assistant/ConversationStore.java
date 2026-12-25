package fr.studyhub.assistant;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.ai.AiRouter;
import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Le propriétaire est toujours un paramètre : une réponse s'enregistre hors de la requête qui l'a demandée. */
@Repository
@Transactional
class ConversationStore {

    /** {@code courseIds} : cours dont une information figurait dans la demande qui a produit ce message. */
    record StoredMessage(MessageView view, Set<UUID> courseIds) {
    }

    private static final String COLUMNS = "id, title, course_id, subject_id, model, updated_at";

    private final JdbcClient jdbc;

    ConversationStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    List<ConversationView> list(UUID ownerId) {
        return jdbc.sql("select " + COLUMNS + " from conversation where owner_id = ? order by updated_at desc")
                .param(ownerId).query(ConversationStore::conversation).list();
    }

    @Transactional(readOnly = true)
    ConversationView get(UUID ownerId, UUID id) {
        return jdbc.sql("select " + COLUMNS + " from conversation where id = ? and owner_id = ?")
                .params(id, ownerId).query(ConversationStore::conversation).optional()
                .orElseThrow(() -> new NotFoundException("Cette conversation n'existe pas ou a été supprimée."));
    }

    @Transactional(readOnly = true)
    List<StoredMessage> messages(UUID ownerId, UUID conversationId) {
        Map<UUID, List<SourceView>> sources = new HashMap<>();
        jdbc.sql("""
                select s.* from message_source s join conversation_message m on m.id = s.message_id
                where m.conversation_id = ? and m.owner_id = ? order by s.number
                """).params(conversationId, ownerId).query((ResultSet row) -> {
            sources.computeIfAbsent(row.getObject("message_id", UUID.class), id -> new ArrayList<>()).add(source(row));
        });
        return jdbc.sql("""
                select id, role, content, status, model, cloud, provider_id, provider, route_reason, duration_ms, course_ids,
                       created_at, origin
                from conversation_message where conversation_id = ? and owner_id = ? order by position
                """).params(conversationId, ownerId).query((row, index) -> message(row, sources)).list();
    }

    UUID create(UUID ownerId, String title, UUID courseId, UUID subjectId) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                insert into conversation (id, owner_id, title, course_id, subject_id, created_at, updated_at)
                values (:id, :owner, :title, :course, :subject, now(), now())
                """)
                .param("id", id).param("owner", ownerId).param("title", title)
                .param("course", courseId).param("subject", subjectId).update();
        return id;
    }

    void update(UUID ownerId, UUID id, String title, UUID courseId, UUID subjectId) {
        jdbc.sql("""
                update conversation set title = :title, course_id = :course, subject_id = :subject
                where id = :id and owner_id = :owner
                """)
                .param("id", id).param("owner", ownerId).param("title", title)
                .param("course", courseId).param("subject", subjectId).update();
    }

    void delete(UUID ownerId, UUID id) {
        jdbc.sql("delete from conversation where id = ? and owner_id = ?").params(id, ownerId).update();
    }

    void addQuestion(UUID ownerId, UUID conversationId, String text) {
        touch(ownerId, conversationId, null);
        insert(ownerId, conversationId, MessageView.question(text), Set.of());
    }

    /** Remplace la réponse à la dernière question, s'il y en avait déjà une. */
    void saveAnswer(UUID ownerId, UUID conversationId, MessageView answer, Set<UUID> courseIds) {
        // Seul un modèle local est proposé à nouveau : une question ne part en ligne que si on le choisit.
        touch(ownerId, conversationId, Boolean.TRUE.equals(answer.cloud()) ? null : answer.model());
        jdbc.sql("""
                delete from conversation_message m where m.conversation_id = :id and m.owner_id = :owner
                and m.position > (select max(q.position) from conversation_message q
                                  where q.conversation_id = :id and q.role = 'USER')
                """).param("id", conversationId).param("owner", ownerId).update();
        insert(ownerId, conversationId, answer, courseIds);
    }

    /** Verrouille aussi la conversation, pour que deux messages n'obtiennent pas la même position. */
    private void touch(UUID ownerId, UUID id, String model) {
        int updated = jdbc.sql("""
                update conversation set updated_at = now(), model = coalesce(:model, model)
                where id = :id and owner_id = :owner
                """).param("model", model).param("id", id).param("owner", ownerId).update();
        if (updated == 0) {
            throw new NotFoundException("Cette conversation n'existe pas ou a été supprimée.");
        }
    }

    private void insert(UUID ownerId, UUID conversationId, MessageView message, Set<UUID> courseIds) {
        jdbc.sql("""
                insert into conversation_message (id, owner_id, conversation_id, position, role, content, status, model,
                                                  cloud, provider_id, provider, route_reason, duration_ms, course_ids,
                                                  origin, created_at)
                select :id, :owner, :conversation, coalesce(max(position), -1) + 1, :role, :content, :status, :model,
                       :cloud, :providerId, :provider, :route, :duration, :courses, :origin, now()
                from conversation_message where conversation_id = :conversation
                """)
                .param("id", message.id()).param("owner", ownerId).param("conversation", conversationId)
                .param("role", message.role().name()).param("content", message.content())
                .param("status", message.status().name()).param("model", message.model())
                .param("providerId", message.provider() == null ? null : message.provider().id())
                .param("provider", message.provider() == null ? null : message.provider().name())
                .param("route", message.route() == null ? null : message.route().name())
                .param("cloud", message.cloud()).param("duration", message.durationMs())
                .param("courses", courseIds.toArray(UUID[]::new)).param("origin", message.origin().name()).update();
        for (SourceView source : message.sources()) {
            // Le document a pu être supprimé pendant la rédaction.
            jdbc.sql("""
                    insert into message_source (message_id, owner_id, number, cited, document_id, title, section, page_start,
                                                page_end, excerpt)
                    values (:message, :owner, :number, :cited,
                            (select id from document where id = :document and owner_id = :owner for key share),
                            :title, :section, :start, :end, :excerpt)
                    """)
                    .param("message", message.id()).param("owner", ownerId).param("number", source.number())
                    .param("cited", source.cited()).param("document", source.documentId()).param("title", source.title())
                    .param("section", source.section()).param("start", source.pageStart()).param("end", source.pageEnd())
                    .param("excerpt", source.excerpt()).update();
        }
    }

    private static ConversationView conversation(ResultSet row, int index) throws SQLException {
        return new ConversationView(row.getObject("id", UUID.class), row.getString("title"),
                row.getObject("course_id", UUID.class), row.getObject("subject_id", UUID.class),
                row.getString("model"), row.getTimestamp("updated_at").toInstant());
    }

    private static SourceView source(ResultSet row) throws SQLException {
        return new SourceView(row.getInt("number"), row.getBoolean("cited"), row.getObject("document_id", UUID.class),
                row.getString("title"), row.getString("section"), row.getInt("page_start"), row.getInt("page_end"),
                row.getString("excerpt"));
    }

    private static StoredMessage message(ResultSet row, Map<UUID, List<SourceView>> sources) throws SQLException {
        UUID id = row.getObject("id", UUID.class);
        UUID[] courses = (UUID[]) row.getArray("course_ids").getArray();
        String provider = row.getString("provider");
        String route = row.getString("route_reason");
        return new StoredMessage(new MessageView(id,
                MessageView.Role.valueOf(row.getString("role")), row.getString("content"),
                MessageView.Status.valueOf(row.getString("status")), row.getString("model"),
                row.getObject("cloud", Boolean.class),
                provider == null ? null : new MessageView.Provider(row.getObject("provider_id", UUID.class), provider),
                route == null ? null : AiRouter.Reason.valueOf(route), row.getObject("duration_ms", Long.class),
                row.getTimestamp("created_at").toInstant(), MessageView.Origin.valueOf(row.getString("origin")),
                courses.length > 0, sources.getOrDefault(id, List.of())), Set.copyOf(Arrays.asList(courses)));
    }
}
