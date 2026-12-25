# Travaux asynchrones et flux SSE

## Travaux longs : une table, pas `@Async` seul

Un `@Async` en mémoire disparaît si le serveur redémarre pendant l'OCR. La file est donc une table PostgreSQL, sans Kafka ni Redis tant qu'un seul serveur suffit.

```sql
-- fichier: backend/src/main/resources/db/migration/V2__create_document_and_ingestion.sql
CREATE TABLE document (
    id         uuid PRIMARY KEY,
    owner_id   uuid NOT NULL,
    course_id  uuid NOT NULL,
    filename   varchar(255) NOT NULL,
    role       varchar(20) NOT NULL CHECK (role IN ('COURSE', 'EXERCISES', 'CORRECTION', 'ANNEX')),
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE
);
CREATE INDEX document_course_idx ON document (course_id);

CREATE TABLE document_version (
    id          uuid PRIMARY KEY,
    document_id uuid NOT NULL REFERENCES document (id) ON DELETE CASCADE,
    number      int NOT NULL,
    media_type  varchar(100) NOT NULL,
    sha256      char(64) NOT NULL,
    storage_key uuid NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (document_id, number)
);

CREATE TABLE ingestion_job (
    id           uuid PRIMARY KEY,
    version_id   uuid NOT NULL REFERENCES document_version (id) ON DELETE CASCADE,
    status       varchar(20) NOT NULL DEFAULT 'PENDING'
                 CHECK (status IN ('PENDING', 'RUNNING', 'DONE', 'FAILED')),
    attempts     int NOT NULL DEFAULT 0,
    locked_until timestamptz,
    error_code   varchar(50),
    created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ingestion_job_version_idx ON ingestion_job (version_id);
CREATE INDEX ingestion_job_todo_idx ON ingestion_job (created_at) WHERE status IN ('PENDING', 'RUNNING');
```

```java
// fichier: backend/src/main/java/fr/studyhub/ingestion/IngestionQueue.java
package fr.studyhub.ingestion;

import java.time.Duration;
import java.util.Optional;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

@Repository
public class IngestionQueue {

    static final int MAX_ATTEMPTS = 3;

    public record Job(UUID id, UUID versionId, int attempts) {}

    private final JdbcClient jdbc;

    IngestionQueue(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Réserve un travail. Une réservation expirée (serveur tué) redevient disponible. */
    public Optional<Job> claim(Duration lease) {
        return jdbc.sql("""
                UPDATE ingestion_job SET status = 'RUNNING', attempts = attempts + 1,
                       locked_until = now() + make_interval(secs => :lease)
                WHERE id = (SELECT id FROM ingestion_job
                            WHERE attempts < :max
                              AND (status = 'PENDING' OR (status = 'RUNNING' AND locked_until < now()))
                            ORDER BY created_at
                            FOR UPDATE SKIP LOCKED LIMIT 1)
                RETURNING id, version_id, attempts
                """)
                .param("lease", lease.toSeconds())
                .param("max", MAX_ATTEMPTS)
                .query((row, index) -> new Job(row.getObject("id", UUID.class),
                        row.getObject("version_id", UUID.class), row.getInt("attempts")))
                .optional();
    }

    public void complete(Job job) {
        jdbc.sql("UPDATE ingestion_job SET status = 'DONE', locked_until = NULL WHERE id = :id AND attempts = :attempts")
                .param("id", job.id()).param("attempts", job.attempts()).update();
    }

    public void fail(Job job, String errorCode) {
        jdbc.sql("""
                UPDATE ingestion_job SET error_code = :code, locked_until = NULL,
                       status = CASE WHEN attempts >= :max THEN 'FAILED' ELSE 'PENDING' END
                WHERE id = :id AND attempts = :attempts
                """)
                .param("code", errorCode).param("max", MAX_ATTEMPTS)
                .param("id", job.id()).param("attempts", job.attempts()).update();
    }
}
```

- `SKIP LOCKED` laisse deux workers prendre deux travaux différents sans s'attendre.
- La condition sur `attempts` empêche un worker dont la réservation a expiré d'écraser le résultat du suivant.
- Le bail doit dépasser le délai maximal d'OCR, sinon le travail est lancé deux fois.
- Un travail dont le worker meurt à la dernière tentative reste `RUNNING`. Une tâche planifiée passe en `FAILED` ceux dont le bail a expiré et dont `attempts` a atteint le maximum.
- Le traitement est idempotent : il remplace le résultat précédent en une transaction au lieu d'en ajouter.
- Un échec d'analyse n'empêche jamais de consulter le fichier original.
- Le nom de fichier de l'utilisateur ne sert qu'à l'affichage. Sur le disque, on utilise `storage_key`.

## Contrat SSE de StudyHub

`EventSource` ne sait pas envoyer de `POST` ; le front lit donc le flux avec `fetch`. Le contrat est commun au backend et à `react-typescript-expert` :

| Événement | Données | Nombre |
|---|---|---|
| `token` | `{"text": "..."}` | 0 à n |
| `sources` | `[{"ref": "S1", "documentId": "...", "documentName": "...", "section": "...", "pageStart": 3, "pageEnd": 4, "excerpt": "..."}]` | 0 ou 1, avant le premier `token` |
| `error` | `{"code": "AI_UNAVAILABLE"}` | 0 ou 1, dernier |
| `done` | `{}` | 0 ou 1, dernier |

Les données sont toujours du JSON : un jeton brut contenant un retour à la ligne casserait le format SSE. Un flux se termine par `done` ou `error`. S'il s'arrête sans l'un des deux, le front affiche une réponse interrompue. `CITATION_INVALID` est un code d'erreur possible : le texte reste affiché avec un avertissement.

```java
// fichier: backend/src/main/java/fr/studyhub/shared/SseEvents.java
package fr.studyhub.shared;

import java.util.Map;

import org.springframework.http.codec.ServerSentEvent;
import reactor.core.publisher.Flux;

public final class SseEvents {

    private SseEvents() {
    }

    public static Flux<ServerSentEvent<Object>> answer(Object sources, Flux<String> tokens) {
        return Flux.concat(
                        Flux.just(event("sources", sources)),
                        tokens.map(text -> event("token", Map.of("text", text))),
                        Flux.just(event("done", Map.of())))
                .onErrorResume(error -> Flux.just(event("error", Map.of("code", "AI_UNAVAILABLE"))));
    }

    private static ServerSentEvent<Object> event(String name, Object data) {
        return ServerSentEvent.builder(data).event(name).build();
    }
}
```

Le contrôleur renvoie ce `Flux` avec `produces = MediaType.TEXT_EVENT_STREAM_VALUE`. Journalise l'erreur côté serveur avant de la réduire à un code, et règle `spring.mvc.async.request-timeout` au-dessus de la durée maximale d'une réponse. Quand le client ferme la connexion, l'abonnement est annulé et la génération doit s'arrêter : teste-le.
