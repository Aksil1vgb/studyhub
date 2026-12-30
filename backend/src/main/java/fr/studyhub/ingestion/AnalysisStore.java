package fr.studyhub.ingestion;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import fr.studyhub.document.DocumentFormat;
import fr.studyhub.document.DocumentRole;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** Le propriétaire est toujours un paramètre : l'analyse tourne hors de toute requête. */
@Repository
@Transactional
class AnalysisStore {

    record Job(UUID versionId, UUID ownerId, DocumentFormat format, UUID runId, int attempts) {
    }

    /** @param pages pages qui contiennent du texte */
    record Validated(UUID documentId, UUID courseId, DocumentRole role, int pages) {
    }

    private static final String VIEW = """
            select d.id as document_id, d.course_id, coalesce(a.state, 'PENDING') as state, a.step,
                   coalesce(a.step_done, 0) as done, coalesce(a.step_total, 0) as total, a.error, a.validated_at,
                   p.pages, p.ocr, p.empty
            from document d
            join lateral (select id from document_version where document_id = d.id order by number desc limit 1) v on true
            left join document_analysis a on a.version_id = v.id
            left join lateral (select count(*) as pages, count(*) filter (where ocr) as ocr,
                                      count(*) filter (where content = '') as empty
                               from document_page where version_id = v.id) p on true
            where d.owner_id = :owner
            """;

    private final JdbcClient jdbc;

    AnalysisStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /** Documents validés qui contiennent du texte, du plus ancien au plus récent. */
    @Transactional(readOnly = true)
    List<Validated> validated(UUID ownerId) {
        return jdbc.sql("""
                select d.id, d.course_id, d.role, p.pages
                from document d
                join lateral (select id from document_version where document_id = d.id order by number desc limit 1) v on true
                join document_analysis a on a.version_id = v.id and a.state = 'VALIDATED'
                join lateral (select count(*)::int as pages from document_page where version_id = v.id and btrim(content) <> '') p
                    on p.pages > 0
                where d.owner_id = ? order by d.created_at, d.id
                """).param(ownerId).query((row, index) -> new Validated(row.getObject("id", UUID.class),
                row.getObject("course_id", UUID.class), DocumentRole.valueOf(row.getString("role")), row.getInt("pages"))).list();
    }

    // --- Analyse en arrière-plan

    /**
     * Réserve le plus ancien document à analyser. Appelé quand aucune analyse ne tourne : une ligne RUNNING vient
     * donc d'un arrêt ou d'une sauvegarde restaurée, et se reprend.
     */
    Optional<Job> claim() {
        UUID run = UUID.randomUUID();
        return jdbc.sql("""
                insert into document_analysis (version_id, owner_id, state, run_id, attempts, updated_at)
                select v.id, v.owner_id, 'RUNNING', :run, 1, now()
                from document_version v left join document_analysis a on a.version_id = v.id
                where a.version_id is null or a.state in ('PENDING', 'RUNNING')
                order by v.created_at, v.id limit 1
                on conflict (version_id) do update set state = 'RUNNING', run_id = excluded.run_id,
                    attempts = document_analysis.attempts + 1, updated_at = now()
                returning version_id, owner_id, attempts,
                    (select format from document_version v where v.id = document_analysis.version_id) as format
                """).param("run", run)
                .query((row, index) -> new Job(row.getObject("version_id", UUID.class),
                        row.getObject("owner_id", UUID.class), DocumentFormat.valueOf(row.getString("format")), run,
                        row.getInt("attempts"))).optional();
    }

    void progress(Job job, AnalysisStep step, int done, int total) {
        jdbc.sql("""
                update document_analysis set step = :step, step_done = :done, step_total = :total, updated_at = now()
                where version_id = :version and run_id = :run
                """).param("step", step.name()).param("done", done).param("total", total)
                .param("version", job.versionId()).param("run", job.runId()).update();
    }

    Map<Integer, PageLines> ocrPages(Job job) {
        return jdbc.sql("select number, content from document_page where version_id = ? and ocr")
                .param(job.versionId())
                .query((row, index) -> PageLines.ofText(row.getInt("number"), row.getString("content"), true)).stream()
                .collect(Collectors.toMap(PageLines::number, Function.identity()));
    }

    void saveOcrPage(Job job, PageLines page) {
        if (lock(job)) {
            insertPage(job, page);
        }
    }

    /** Enregistre tout le résultat. Faux si l'analyse a été relancée ou le document supprimé entre-temps. */
    boolean complete(Job job, DocumentReader.Reading reading) {
        if (!lock(job)) {
            return false;
        }
        clear(job.versionId());
        reading.pages().forEach(page -> insertPage(job, page));
        insertSections(job.ownerId(), job.versionId(), reading.sections());
        reading.items().forEach(item -> insertItem(job.ownerId(), job.versionId(), item, ItemView.Origin.RULE));
        return finish(job, AnalysisState.TO_REVIEW, null);
    }

    boolean fail(Job job, String message) {
        return finish(job, AnalysisState.FAILED, message);
    }

    private boolean finish(Job job, AnalysisState state, String error) {
        return jdbc.sql("""
                update document_analysis set state = :state, error = :error, step = null, step_done = 0, step_total = 0,
                    run_id = null, attempts = 0, revision = revision + 1, updated_at = now()
                where version_id = :version and run_id = :run
                """).param("state", state.name()).param("error", error).param("version", job.versionId())
                .param("run", job.runId()).update() == 1;
    }

    /** @param toReview documents du même cours qui attendent une relecture */
    record Read(UUID documentId, String title, UUID courseId, int toReview) {
    }

    @Transactional(readOnly = true)
    Optional<Read> read(Job job) {
        return jdbc.sql("""
                select d.id as document_id, d.title, d.course_id,
                       (select count(*)::int from document other
                        join lateral (select id from document_version where document_id = other.id order by number desc limit 1) last on true
                        join document_analysis a on a.version_id = last.id and a.state = 'TO_REVIEW'
                        where other.course_id = d.course_id) as to_review
                from document_version v join document d on d.id = v.document_id where v.id = ?
                """).param(job.versionId()).query(Read.class).optional();
    }

    private boolean lock(Job job) {
        return jdbc.sql("select 1 from document_analysis where version_id = ? and run_id = ? for update")
                .params(job.versionId(), job.runId()).query(Integer.class).optional().isPresent();
    }

    private void insertPage(Job job, PageLines page) {
        jdbc.sql("""
                insert into document_page (version_id, owner_id, number, content, ocr)
                values (:version, :owner, :number, :content, :ocr)
                on conflict (version_id, number) do update set content = excluded.content, ocr = excluded.ocr
                """).param("version", job.versionId()).param("owner", job.ownerId()).param("number", page.number())
                .param("content", page.text()).param("ocr", page.ocr()).update();
    }

    private void clear(UUID versionId) {
        for (String table : List.of("document_page", "document_section", "extracted_item")) {
            jdbc.sql("delete from " + table + " where version_id = ?").param(versionId).update();
        }
    }

    // --- Relecture

    @Transactional(readOnly = true)
    List<AnalysisView> list(UUID ownerId) {
        return jdbc.sql(VIEW).param("owner", ownerId).query(AnalysisStore::view).list();
    }

    @Transactional(readOnly = true)
    AnalysisView get(UUID ownerId, UUID documentId) {
        return jdbc.sql(VIEW + " and d.id = :document").param("owner", ownerId).param("document", documentId)
                .query(AnalysisStore::view).single();
    }

    /** Recommence tout, corrections comprises. */
    void restart(UUID ownerId, UUID versionId) {
        clear(versionId);
        jdbc.sql("""
                insert into document_analysis (version_id, owner_id, state, updated_at)
                values (:version, :owner, 'PENDING', now())
                on conflict (version_id) do update set state = 'PENDING', run_id = null, attempts = 0, step = null,
                    step_done = 0, step_total = 0, error = null, validated_at = null,
                    revision = document_analysis.revision + 1, updated_at = now()
                """).param("version", versionId).param("owner", ownerId).update();
    }

    /** Valide le texte, le plan et les passages qui n'ont pas été écartés. Faux si le document n'est pas prêt. */
    boolean validate(UUID versionId) {
        int updated = jdbc.sql("""
                update document_analysis set state = 'VALIDATED', validated_at = now(), updated_at = now()
                where version_id = ? and state in ('TO_REVIEW', 'VALIDATED')
                """).param(versionId).update();
        if (updated == 1) {
            jdbc.sql("update extracted_item set status = 'VALIDATED' where version_id = ? and status = 'PROPOSED'")
                    .param(versionId).update();
        }
        return updated == 1;
    }

    @Transactional(readOnly = true)
    List<UUID> versionsToReview(UUID ownerId, UUID courseId) {
        return jdbc.sql("""
                select a.version_id from document_analysis a join document_version v on v.id = a.version_id
                join document d on d.id = v.document_id
                where d.owner_id = ? and d.course_id = ? and a.state = 'TO_REVIEW'
                """).params(ownerId, courseId).query(UUID.class).list();
    }

    @Transactional(readOnly = true)
    List<PageView> pages(UUID versionId) {
        return jdbc.sql("select number, content, ocr, edited from document_page where version_id = ? order by number")
                .param(versionId).query(PageView.class).list();
    }

    @Transactional(readOnly = true)
    Optional<PageView> page(UUID versionId, int number) {
        return jdbc.sql("select number, content, ocr, edited from document_page where version_id = ? and number = ?")
                .params(versionId, number).query(PageView.class).optional();
    }

    void editPage(UUID versionId, int number, String content) {
        int updated = jdbc.sql("""
                update document_page set content = :content, edited = true
                where version_id = :version and number = :number and content <> :content
                """).param("content", content).param("version", versionId).param("number", number).update();
        if (updated == 1) {
            changed(versionId);
        }
    }

    @Transactional(readOnly = true)
    List<Section> sections(UUID versionId) {
        return jdbc.sql("select level, title, page from document_section where version_id = ? order by position")
                .param(versionId).query(Section.class).list();
    }

    void replaceSections(UUID ownerId, UUID versionId, List<Section> sections) {
        jdbc.sql("delete from document_section where version_id = ?").param(versionId).update();
        insertSections(ownerId, versionId, sections);
        changed(versionId);
    }

    private void insertSections(UUID ownerId, UUID versionId, List<Section> sections) {
        for (int i = 0; i < sections.size(); i++) {
            Section section = sections.get(i);
            jdbc.sql("""
                    insert into document_section (id, owner_id, version_id, position, level, title, page)
                    values (:id, :owner, :version, :position, :level, :title, :page)
                    """).param("id", UUID.randomUUID()).param("owner", ownerId).param("version", versionId)
                    .param("position", i).param("level", section.level()).param("title", section.title())
                    .param("page", section.page()).update();
        }
    }

    private void changed(UUID versionId) {
        jdbc.sql("update document_analysis set revision = revision + 1, updated_at = now() where version_id = ?")
                .param(versionId).update();
    }

    @Transactional(readOnly = true)
    List<ItemView> items(UUID versionId) {
        return jdbc.sql("""
                select id, type, title, content, page_start, page_end, status, origin, edited from extracted_item
                where version_id = ? order by page_start, created_at, id
                """).param(versionId).query(AnalysisStore::item).list();
    }

    @Transactional(readOnly = true)
    Optional<ItemView> item(UUID versionId, UUID id) {
        return jdbc.sql("""
                select id, type, title, content, page_start, page_end, status, origin, edited from extracted_item
                where version_id = ? and id = ?
                """).params(versionId, id).query(AnalysisStore::item).optional();
    }

    UUID insertItem(UUID ownerId, UUID versionId, DetectedItem item, ItemView.Origin origin) {
        UUID id = UUID.randomUUID();
        jdbc.sql("""
                insert into extracted_item (id, owner_id, version_id, type, title, content, page_start, page_end, status,
                                            origin, created_at)
                values (:id, :owner, :version, :type, :title, :content, :start, :end, :status, :origin, clock_timestamp())
                """).param("id", id).param("owner", ownerId).param("version", versionId)
                .param("type", item.type().name()).param("title", item.title()).param("content", item.content())
                .param("start", item.pageStart()).param("end", item.pageEnd())
                .param("status", (origin == ItemView.Origin.USER ? ItemView.Status.VALIDATED : ItemView.Status.PROPOSED).name())
                .param("origin", origin.name()).update();
        return id;
    }

    void updateItem(UUID versionId, ItemView item) {
        jdbc.sql("""
                update extracted_item set type = :type, title = :title, content = :content, page_start = :start,
                    page_end = :end, status = :status, edited = :edited
                where id = :id and version_id = :version
                """).param("type", item.type().name()).param("title", item.title()).param("content", item.content())
                .param("start", item.pageStart()).param("end", item.pageEnd()).param("status", item.status().name())
                .param("edited", item.edited()).param("id", item.id()).param("version", versionId).update();
    }

    void deleteItem(UUID versionId, UUID id) {
        jdbc.sql("delete from extracted_item where id = ? and version_id = ?").params(id, versionId).update();
    }

    private static AnalysisView view(ResultSet row, int index) throws SQLException {
        String step = row.getString("step");
        var validatedAt = row.getTimestamp("validated_at");
        AnalysisState state = AnalysisState.valueOf(row.getString("state"));
        // Pendant l'analyse, seules les pages déjà lues par OCR sont enregistrées : leur nombre n'a pas de sens.
        boolean read = state == AnalysisState.TO_REVIEW || state == AnalysisState.VALIDATED;
        return new AnalysisView(row.getObject("document_id", UUID.class), row.getObject("course_id", UUID.class), state,
                step == null ? null : AnalysisStep.valueOf(step), row.getInt("done"), row.getInt("total"),
                row.getString("error"), read ? row.getInt("pages") : 0, read ? row.getInt("ocr") : 0,
                read ? row.getInt("empty") : 0, validatedAt == null ? null : validatedAt.toInstant());
    }

    private static ItemView item(ResultSet row, int index) throws SQLException {
        return new ItemView(row.getObject("id", UUID.class), ItemType.valueOf(row.getString("type")),
                row.getString("title"), row.getString("content"), row.getInt("page_start"), row.getInt("page_end"),
                ItemView.Status.valueOf(row.getString("status")), ItemView.Origin.valueOf(row.getString("origin")),
                row.getBoolean("edited"));
    }
}
