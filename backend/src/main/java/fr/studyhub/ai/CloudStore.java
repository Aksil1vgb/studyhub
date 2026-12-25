package fr.studyhub.ai;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import fr.studyhub.shared.NotFoundException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;

/** Fournisseurs, modèles, autorisations et réglages de l'IA en ligne. */
@Repository
class CloudStore {

    /** Pour l'écran : la clé n'en fait pas partie. */
    record Provider(UUID id, String name, String baseUrl) {
    }

    record Credentials(String baseUrl, byte[] encryptedKey) {
    }

    record Settings(AiMode mode, UUID cloudModelId, BigDecimal monthlyLimit) {
        static final Settings DEFAULT = new Settings(AiMode.LOCAL, null, BigDecimal.valueOf(5));
    }

    /** {@code courses} : titres actuels, nuls pour les cours supprimés. */
    record Call(Instant createdAt, String task, String provider, String model, String outcome, List<String> courses,
            Integer promptTokens, Integer outputTokens, BigDecimal cost, boolean costEstimated) {
    }

    private static final String MODELS = """
            select m.id, m.provider_id, p.name as provider, m.name, m.input_price, m.output_price
            from cloud_model m join cloud_provider p on p.id = m.provider_id where m.owner_id = :owner
            """;

    private final JdbcClient jdbc;

    CloudStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    // --- Fournisseurs

    List<Provider> providers(UUID ownerId) {
        return jdbc.sql("select id, name, base_url from cloud_provider where owner_id = ? order by created_at, id")
                .param(ownerId).query(Provider.class).list();
    }

    Provider provider(UUID ownerId, UUID id) {
        return jdbc.sql("select id, name, base_url from cloud_provider where owner_id = ? and id = ?")
                .params(ownerId, id).query(Provider.class).optional().orElseThrow(CloudStore::noProvider);
    }

    Credentials credentials(UUID ownerId, UUID providerId) {
        return jdbc.sql("select base_url, api_key from cloud_provider where owner_id = ? and id = ?")
                .params(ownerId, providerId)
                .query((row, index) -> new Credentials(row.getString("base_url"), row.getBytes("api_key"))).optional()
                .orElseThrow(CloudStore::noProvider);
    }

    boolean nameTaken(UUID ownerId, String name, UUID except) {
        return jdbc.sql("""
                select count(*) from cloud_provider
                where owner_id = :owner and lower(name) = lower(:name) and id is distinct from :except::uuid
                """).param("owner", ownerId).param("name", name).param("except", except).query(Integer.class).single() > 0;
    }

    UUID addProvider(UUID ownerId, String name, String baseUrl, byte[] key) {
        UUID id = UUID.randomUUID();
        jdbc.sql("insert into cloud_provider (id, owner_id, name, base_url, api_key) values (?, ?, ?, ?, ?)")
                .params(id, ownerId, name, baseUrl, key).update();
        return id;
    }

    /** {@code key} nulle : la clé enregistrée est gardée. */
    void updateProvider(UUID ownerId, UUID id, String name, byte[] key) {
        jdbc.sql("""
                update cloud_provider set name = :name, api_key = coalesce(:key::bytea, api_key)
                where id = :id and owner_id = :owner
                """).param("name", name).param("key", key).param("id", id).param("owner", ownerId).update();
    }

    void deleteProvider(UUID ownerId, UUID id) {
        jdbc.sql("delete from cloud_provider where id = ? and owner_id = ?").params(id, ownerId).update();
    }

    // --- Modèles

    List<CloudModel> models(UUID ownerId) {
        return jdbc.sql(MODELS + " order by m.created_at, m.id").param("owner", ownerId).query(CloudModel.class).list();
    }

    Optional<CloudModel> model(UUID ownerId, UUID id) {
        return jdbc.sql(MODELS + " and m.id = :id").param("owner", ownerId).param("id", id).query(CloudModel.class)
                .optional();
    }

    /** Remplace les prix si ce modèle est déjà ajouté. */
    UUID saveModel(UUID ownerId, UUID providerId, String name, BigDecimal inputPrice, BigDecimal outputPrice) {
        return jdbc.sql("""
                insert into cloud_model (id, owner_id, provider_id, name, input_price, output_price)
                values (gen_random_uuid(), :owner, :provider, :name, :input, :output)
                on conflict (provider_id, name) do update
                set input_price = excluded.input_price, output_price = excluded.output_price
                returning id
                """).param("owner", ownerId).param("provider", providerId).param("name", name)
                .param("input", inputPrice).param("output", outputPrice).query(UUID.class).single();
    }

    void deleteModel(UUID ownerId, UUID id) {
        jdbc.sql("delete from cloud_model where id = ? and owner_id = ?").params(id, ownerId).update();
    }

    // --- Autorisations

    List<UUID> allowedCourses(UUID ownerId, UUID providerId) {
        return jdbc.sql("select course_id from cloud_consent where owner_id = ? and provider_id = ? order by granted_at")
                .params(ownerId, providerId).query(UUID.class).list();
    }

    void allow(UUID ownerId, UUID providerId, UUID courseId) {
        // La jointure refuse le cours d'un autre compte.
        int found = jdbc.sql("""
                insert into cloud_consent (provider_id, course_id, owner_id)
                select p.id, c.id, p.owner_id from cloud_provider p join course c on c.owner_id = p.owner_id
                where p.id = :provider and c.id = :course and p.owner_id = :owner
                on conflict (provider_id, course_id) do update set owner_id = excluded.owner_id
                """).param("provider", providerId).param("course", courseId).param("owner", ownerId).update();
        if (found == 0) {
            throw new NotFoundException("Ce cours ou ce fournisseur n'existe plus.");
        }
    }

    void withdraw(UUID ownerId, UUID providerId, UUID courseId) {
        jdbc.sql("delete from cloud_consent where owner_id = ? and provider_id = ? and course_id = ?")
                .params(ownerId, providerId, courseId).update();
    }

    /** Cours sans autorisation. Relu à chaque envoi : un retrait agit aussitôt. */
    List<CloudNotAllowedException.Course> blocked(UUID ownerId, UUID providerId, Set<UUID> courseIds) {
        return jdbc.sql("""
                select wanted.id, c.title from unnest(:courses::uuid[]) as wanted(id)
                left join course c on c.id = wanted.id and c.owner_id = :owner
                where not exists (select 1 from cloud_consent a where a.course_id = wanted.id
                                  and a.provider_id = :provider and a.owner_id = :owner)
                order by c.title nulls last
                """).param("courses", courseIds.toArray(UUID[]::new)).param("owner", ownerId)
                .param("provider", providerId).query(CloudNotAllowedException.Course.class).list();
    }

    // --- Réglages et journal

    Settings settings(UUID ownerId) {
        return jdbc.sql("select mode, cloud_model_id, monthly_limit from ai_settings where owner_id = ?").param(ownerId)
                .query(Settings.class).optional().orElse(Settings.DEFAULT);
    }

    void saveSettings(UUID ownerId, Settings settings) {
        jdbc.sql("""
                insert into ai_settings (owner_id, mode, cloud_model_id, monthly_limit) values (:owner, :mode, :model, :limit)
                on conflict (owner_id) do update set mode = excluded.mode, cloud_model_id = excluded.cloud_model_id,
                                                     monthly_limit = excluded.monthly_limit
                """).param("owner", ownerId).param("mode", settings.mode().name())
                .param("model", settings.cloudModelId()).param("limit", settings.monthlyLimit()).update();
    }

    BigDecimal spentThisMonth(UUID ownerId) {
        return jdbc.sql("""
                select coalesce(sum(cost), 0) from ai_call
                where owner_id = ? and cloud and created_at >= date_trunc('month', now())
                """).param(ownerId).query(BigDecimal.class).single();
    }

    List<Call> calls(UUID ownerId, int limit) {
        return jdbc.sql("""
                select a.created_at, a.task, a.provider, a.model, a.outcome, a.prompt_tokens, a.output_tokens, a.cost,
                       a.cost_estimated, array(select c.title from unnest(a.course_ids) as used(id)
                                               left join course c on c.id = used.id and c.owner_id = a.owner_id
                                               order by c.title nulls last) as courses
                from ai_call a where a.owner_id = :owner and a.cloud order by a.created_at desc limit :limit
                """).param("owner", ownerId).param("limit", limit)
                .query((row, index) -> new Call(row.getTimestamp("created_at").toInstant(), row.getString("task"),
                        row.getString("provider"), row.getString("model"), row.getString("outcome"),
                        Arrays.asList((String[]) row.getArray("courses").getArray()),
                        row.getObject("prompt_tokens", Integer.class), row.getObject("output_tokens", Integer.class),
                        row.getBigDecimal("cost"), row.getBoolean("cost_estimated"))).list();
    }

    private static NotFoundException noProvider() {
        return new NotFoundException("Ce fournisseur n'existe plus.");
    }
}
