package fr.studyhub.flashcard;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Réunit des révisions faites sur un autre appareil avec celles d'ici, dans l'ordre où elles ont eu lieu. */
@Component
@Transactional
public class ReviewMerger {

    public record Past(UUID cardId, int rating, LocalDate day, Instant reviewedAt) {
    }

    /** @param missing révisions d'une carte supprimée ici */
    public record Merged(int added, int missing) {
    }

    /** Au-dessus de tout rang réel, le temps de renuméroter. */
    private static final int ASIDE = 1_000_000;

    private final JdbcClient jdbc;
    private final FlashcardStore cards;

    ReviewMerger(JdbcClient jdbc, FlashcardStore cards) {
        this.jdbc = jdbc;
        this.cards = cards;
    }

    /** Une révision déjà connue, même carte et même instant, n'est pas ajoutée deux fois. */
    public Merged merge(UUID ownerId, List<Past> reviews) {
        int added = 0;
        int missing = 0;
        for (var card : reviews.stream().collect(Collectors.groupingBy(Past::cardId)).entrySet()) {
            UUID id = card.getKey();
            // Même verrou qu'une révision faite ici.
            if (jdbc.sql("select id from flashcard where id = ? and owner_id = ? for update").params(id, ownerId)
                    .query(UUID.class).optional().isEmpty()) {
                missing += card.getValue().size();
                continue;
            }
            int before = added;
            for (Past review : card.getValue()) {
                // Le téléphone compte en millisecondes, la base en microsecondes.
                added += jdbc.sql("""
                        insert into flashcard_review (flashcard_id, owner_id, number, rating, day, reviewed_at)
                        select :id, :owner, coalesce(max(number), 0) + 1, :rating, :day, :at
                        from flashcard_review where flashcard_id = :id
                        having coalesce(bool_and(date_trunc('milliseconds', reviewed_at) <> :at), true)
                        """).param("id", id).param("owner", ownerId).param("rating", review.rating())
                        .param("day", review.day()).param("at", Timestamp.from(review.reviewedAt().truncatedTo(ChronoUnit.MILLIS))).update();
            }
            if (added > before) {
                reorder(ownerId, id);
            }
        }
        return new Merged(added, missing);
    }

    private void reorder(UUID ownerId, UUID id) {
        jdbc.sql("update flashcard_review set number = number + ? where flashcard_id = ?").params(ASIDE, id).update();
        jdbc.sql("""
                update flashcard_review r set number = o.rank from (
                    select number, row_number() over (order by reviewed_at, number) as rank
                    from flashcard_review where flashcard_id = :id) o
                where r.flashcard_id = :id and r.number = o.number
                """).param("id", id).update();
        cards.reschedule(ownerId, id);
    }
}
