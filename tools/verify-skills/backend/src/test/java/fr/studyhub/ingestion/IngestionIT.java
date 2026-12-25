package fr.studyhub.ingestion;

import static org.assertj.core.api.Assertions.assertThat;

import java.awt.Color;
import java.awt.Font;
import java.awt.image.BufferedImage;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.UUID;

import fr.studyhub.PostgresConfig;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.graphics.image.LosslessFactory;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.simple.JdbcClient;

@SpringBootTest
@Import(PostgresConfig.class)
class IngestionIT {

    @Autowired
    IngestionQueue queue;
    @Autowired
    JdbcClient jdbc;

    @Test
    void une_reservation_expiree_est_reprise_et_l_ancien_worker_ne_peut_plus_ecrire() throws Exception {
        var id = job();
        var first = queue.claim(Duration.ofSeconds(1)).orElseThrow();
        assertThat(queue.claim(Duration.ofMinutes(1))).isEmpty();
        Thread.sleep(1200);
        var second = queue.claim(Duration.ofMinutes(1)).orElseThrow();
        assertThat(second.id()).isEqualTo(first.id());

        queue.complete(first);
        assertThat(status(id)).isEqualTo("RUNNING");
        queue.fail(second, "OCR_TIMEOUT");
        assertThat(status(id)).isEqualTo("PENDING");
        queue.fail(queue.claim(Duration.ofMinutes(1)).orElseThrow(), "OCR_TIMEOUT");
        assertThat(status(id)).isEqualTo("FAILED");
        assertThat(queue.claim(Duration.ofMinutes(1))).isEmpty();
    }

    @Test
    void un_pdf_scanne_en_francais_devient_lisible(@TempDir Path folder) throws Exception {
        Assumptions.assumeTrue(Files.isExecutable(Path.of("/usr/bin/ocrmypdf")), "OCRmyPDF absent");
        var scan = folder.resolve("scan.pdf");
        var image = new BufferedImage(1600, 500, BufferedImage.TYPE_INT_RGB);
        var graphics = image.createGraphics();
        graphics.setColor(Color.WHITE);
        graphics.fillRect(0, 0, 1600, 500);
        graphics.setColor(Color.BLACK);
        graphics.setFont(new Font(Font.SANS_SERIF, Font.PLAIN, 60));
        graphics.drawString("La mémoire est découpée en pages", 80, 180);
        graphics.drawString("de taille fixe par le système", 80, 300);
        try (var document = new PDDocument()) {
            var page = new PDPage();
            document.addPage(page);
            try (var content = new PDPageContentStream(document, page)) {
                content.drawImage(LosslessFactory.createFromImage(document, image), 30, 500, 550, 172);
            }
            document.save(scan.toFile());
        }
        var extractor = new PdfPageExtractor();
        assertThat(extractor.extract(scan).getFirst().needsOcr()).isTrue();

        var output = folder.resolve("ocr.pdf");
        new OcrRunner(Duration.ofMinutes(1)).addTextLayer(scan, output);
        assertThat(extractor.extract(output).getFirst().text()).contains("mémoire", "découpée", "système");
    }

    private String status(UUID id) {
        return jdbc.sql("SELECT status FROM ingestion_job WHERE id = ?").param(id).query(String.class).single();
    }

    private UUID job() {
        UUID owner = UUID.randomUUID(), subject = UUID.randomUUID(), course = UUID.randomUUID(),
                document = UUID.randomUUID(), version = UUID.randomUUID(), job = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user (id, email, password_hash) VALUES (?, ?, 'x')").params(owner, owner + "@test.invalid").update();
        jdbc.sql("INSERT INTO subject (id, owner_id, name, created_at, version) VALUES (?, ?, 'S', now(), 0)").params(subject, owner).update();
        jdbc.sql("INSERT INTO course (id, owner_id, subject_id, title) VALUES (?, ?, ?, 'C')").params(course, owner, subject).update();
        jdbc.sql("INSERT INTO document (id, owner_id, course_id, filename, role) VALUES (?, ?, ?, 'c.pdf', 'COURSE')").params(document, owner, course).update();
        jdbc.sql("INSERT INTO document_version (id, document_id, number, media_type, sha256, storage_key) VALUES (?, ?, 1, 'application/pdf', repeat('a', 64), gen_random_uuid())").params(version, document).update();
        jdbc.sql("INSERT INTO ingestion_job (id, version_id) VALUES (?, ?)").params(job, version).update();
        return job;
    }
}
