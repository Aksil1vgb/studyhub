package fr.studyhub.backup;

import java.util.List;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/** Tables sauvegardées. Un test échoue si une nouvelle table métier manque ici. */
@Component
public class BackupTables {

    /** Chaque table vient après celles dont elle dépend. */
    public static final List<String> IN_ORDER = List.of("subject", "chapter", "course", "course_note", "document",
            "document_version", "document_analysis", "document_page", "document_section", "extracted_item",
            "document_reading", "study_time", "ai_settings", "ai_call", "ai_model_measure", "conversation",
            "conversation_message", "message_source", "learning_resource",
            "resource_source", "summary_point", "flashcard", "flashcard_review", "quiz_question", "quiz_attempt",
            "quiz_answer", "exercise", "exercise_correction", "exercise_attempt", "visual",
            "exam", "exam_item",
            "phone_import", "phone_study_time", "phone_note", "phone_answer");

    /** Recalculées après une restauration, donc absentes des sauvegardes. */
    public static final List<String> RECOMPUTED = List.of("document_index", "chunk");

    /** Jamais sauvegardées : une clé d'API ne doit pas circuler, et une autorisation d'envoi se redonne. Une file de travail ne reprend pas ailleurs, et un téléphone s'associe à un seul ordinateur. Une notification parle de ce qui s'est passé ici. */
    public static final List<String> EXCLUDED = List.of("cloud_provider", "cloud_model", "cloud_consent",
            "quiz_preparation", "phone_pairing", "notification");

    /** Lues par l'application Android, voir {@code frontend/src/phone/}. */
    static final List<String> PHONE = List.of("subject", "chapter", "course", "course_note", "document",
            "document_version", "document_page", "document_reading", "study_time", "learning_resource", "resource_source",
            "summary_point", "flashcard", "flashcard_review", "quiz_question", "quiz_attempt", "quiz_answer", "exercise",
            "exercise_correction", "exercise_attempt", "visual", "exam", "exam_item", "phone_import", "phone_study_time",
            "phone_note");

    private final JdbcClient jdbc;

    BackupTables(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Numéro de la dernière migration appliquée. */
    int schemaVersion() {
        return jdbc.sql("select max(version::int) from flyway_schema_history where success and version is not null")
                .query(Integer.class).single();
    }

    /** Colonnes que l'on peut écrire, donc sans les colonnes calculées par PostgreSQL. */
    List<String> columns(String table) {
        return jdbc.sql("""
                select column_name from information_schema.columns
                where table_schema = current_schema() and table_name = ? and is_generated = 'NEVER'
                order by ordinal_position
                """).param(table).query(String.class).list();
    }
}
