# Ingestion : extraction, OCR, découpage, stockage

## Table

```sql
-- fichier: backend/src/main/resources/db/migration/V3__create_document_chunk.sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE chunk (
    id              uuid PRIMARY KEY,
    owner_id        uuid NOT NULL,
    course_id       uuid NOT NULL,
    version_id      uuid NOT NULL REFERENCES document_version (id) ON DELETE CASCADE,
    ordinal         int NOT NULL,
    page_start      int NOT NULL,
    page_end        int NOT NULL,
    content         text NOT NULL,
    embedding_model varchar(100) NOT NULL,
    embedding       vector(1024) NOT NULL,
    search          tsvector GENERATED ALWAYS AS (to_tsvector('french', content)) STORED,
    FOREIGN KEY (course_id, owner_id) REFERENCES course (id, owner_id) ON DELETE CASCADE,
    UNIQUE (version_id, ordinal)
);
CREATE INDEX chunk_scope_idx ON chunk (owner_id, course_id);
CREATE INDEX chunk_search_idx ON chunk USING gin (search);
CREATE INDEX chunk_embedding_idx ON chunk USING hnsw (embedding vector_cosine_ops);
```

`owner_id` et `course_id` sont recopiés depuis `document` pour filtrer sans jointure. L'écriture les lit en base, elle ne les reçoit pas de l'appelant. Déplacer un document vers un autre cours met donc à jour `chunk.course_id` dans la même transaction.

`CREATE EXTENSION` demande des droits élevés. Avec un compte applicatif limité, un administrateur la crée avant la première migration.

Le remplacement efface aussi les fragments des versions précédentes du même document : une seule version est cherchable.

## Conversion DOCX et PPTX

```bash
soffice --headless --norestore -env:UserInstallation=file:///tmp/lo-<travail> \
  --convert-to pdf --outdir <sortie> <entrée>
```

- Lance-la comme l'OCR ci-dessous : liste d'arguments, délai maximal, processus enfants tués.
- Un profil `UserInstallation` par travail évite le blocage de deux conversions simultanées.
- `soffice` peut finir avec le code 0 sans rien produire : vérifie que le PDF existe.
- Le PDF produit est conservé, car les numéros de page cités s'y rapportent.

## Extraction

```java
// fichier: backend/src/main/java/fr/studyhub/ingestion/PdfPageExtractor.java
package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.text.PDFTextStripper;

public final class PdfPageExtractor {

    static final int MIN_USEFUL_CHARS = 50;

    public record Page(int number, String text) {
        public boolean needsOcr() {
            return text.chars().filter(Character::isLetterOrDigit).count() < MIN_USEFUL_CHARS;
        }
    }

    public List<Page> extract(Path pdf) throws IOException {
        try (var document = Loader.loadPDF(pdf.toFile())) {
            var stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            var pages = new ArrayList<Page>();
            for (int number = 1; number <= document.getNumberOfPages(); number++) {
                stripper.setStartPage(number);
                stripper.setEndPage(number);
                // PostgreSQL refuse le caractère NUL, présent dans certains PDF
                pages.add(new Page(number, stripper.getText(document).replace("\u0000", "").strip()));
            }
            return pages;
        }
    }
}
```

`Loader.loadPDF` est l'API de PDFBox 3 ; `PDDocument.load` n'existe plus. `setSortByPosition(true)` aide les diapositives mais peut mélanger deux colonnes : compare les deux réglages sur un document à colonnes.

Une page de titre courte déclenche aussi `needsOcr`. C'est sans danger : `--skip-text` laisse intactes les pages qui ont déjà du texte.

## OCR

```java
// fichier: backend/src/main/java/fr/studyhub/ingestion/OcrRunner.java
package fr.studyhub.ingestion;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.TimeUnit;

public final class OcrRunner {

    private final Duration timeout;

    public OcrRunner(Duration timeout) {
        this.timeout = timeout;
    }

    public void addTextLayer(Path input, Path output) throws IOException, InterruptedException {
        var log = output.resolveSibling(output.getFileName() + ".log");
        // Liste d'arguments, pas de shell : un nom de fichier ne peut pas devenir une commande
        var process = new ProcessBuilder(List.of("ocrmypdf", "--skip-text", "-l", "fra+eng",
                "--rotate-pages", "--output-type", "pdf",
                input.toAbsolutePath().toString(), output.toAbsolutePath().toString()))
                .redirectErrorStream(true)
                .redirectOutput(log.toFile())
                .start();
        if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) {
            process.descendants().forEach(ProcessHandle::destroyForcibly);
            process.destroyForcibly();
            throw new IOException("OCR_TIMEOUT");
        }
        if (process.exitValue() != 0) {
            throw new IOException("OCR_FAILED_" + process.exitValue());
        }
    }
}
```

Le backend tourne dans Docker : son image installe `ocrmypdf`, `tesseract-ocr-fra` et `libreoffice`. Sur un Windows nu, ces outils manquent. Le journal écrit à côté du résultat est la seule explication d'un échec : ne le jette pas. Écris-le dans un fichier et non dans un tube non lu, qui bloquerait le processus une fois plein.

L'OCR ne lit ni les formules ni les schémas de façon fiable : signale le document comme « OCR » dans l'interface.

## Découpage

Départ : 1800 caractères par fragment, 200 de recouvrement, coupe de préférence entre paragraphes. Ces valeurs se règlent avec le rappel mesuré, pas à l'intuition.

```java
// fichier: backend/src/main/java/fr/studyhub/rag/PageAwareChunker.java
package fr.studyhub.rag;

import java.util.ArrayList;
import java.util.List;

import fr.studyhub.ingestion.PdfPageExtractor;

public final class PageAwareChunker {

    public record Chunk(int ordinal, int pageStart, int pageEnd, String content) {}

    private final int maxChars;
    private final int overlapChars;

    public PageAwareChunker(int maxChars, int overlapChars) {
        if (overlapChars < 0 || overlapChars >= maxChars / 2) {
            throw new IllegalArgumentException("Le recouvrement doit rester sous la moitié du fragment");
        }
        this.maxChars = maxChars;
        this.overlapChars = overlapChars;
    }

    public List<Chunk> chunk(List<PdfPageExtractor.Page> pages) {
        var text = new StringBuilder();
        var pageOffsets = new ArrayList<int[]>(); // {début dans le texte, numéro de page}
        for (var page : pages) {
            if (page.text().isBlank()) {
                continue;
            }
            if (!text.isEmpty()) {
                text.append("\n\n");
            }
            pageOffsets.add(new int[] {text.length(), page.number()});
            text.append(page.text());
        }
        var chunks = new ArrayList<Chunk>();
        int start = 0;
        while (start < text.length()) {
            int end = start + maxChars >= text.length() ? text.length() : cut(text, start);
            var content = text.substring(start, end).strip();
            if (!content.isEmpty()) {
                chunks.add(new Chunk(chunks.size(), pageAt(pageOffsets, start), pageAt(pageOffsets, end - 1), content));
            }
            if (end == text.length()) {
                break;
            }
            start = wordStart(text, end - overlapChars, end);
        }
        return chunks;
    }

    /** Dernière fin de paragraphe, de phrase, puis de mot dans la seconde moitié du fragment. */
    private int cut(CharSequence text, int start) {
        var window = text.subSequence(start, start + maxChars).toString();
        for (var separator : List.of("\n\n", ". ", "\n", " ")) {
            int index = window.lastIndexOf(separator);
            if (index >= maxChars / 2) {
                return start + index + separator.length();
            }
        }
        return start + maxChars;
    }

    private int wordStart(CharSequence text, int from, int limit) {
        for (int index = from; index < limit; index++) {
            if (Character.isWhitespace(text.charAt(index))) {
                return index + 1;
            }
        }
        return limit;
    }

    private int pageAt(List<int[]> offsets, int position) {
        int page = offsets.getFirst()[1];
        for (var offset : offsets) {
            if (offset[0] > position) {
                break;
            }
            page = offset[1];
        }
        return page;
    }
}
```

## Écriture

```java
// fichier: backend/src/main/java/fr/studyhub/rag/ChunkStore.java
package fr.studyhub.rag;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
class ChunkStore {

    private final JdbcClient jdbc;

    ChunkStore(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    void replace(UUID versionId, String model, List<PageAwareChunker.Chunk> chunks, List<float[]> vectors) {
        if (chunks.size() != vectors.size()) {
            throw new IllegalArgumentException("Un vecteur par fragment est attendu");
        }
        jdbc.sql("""
                DELETE FROM chunk WHERE version_id IN (
                    SELECT id FROM document_version WHERE document_id =
                        (SELECT document_id FROM document_version WHERE id = :version))
                """).param("version", versionId).update();
        for (int i = 0; i < chunks.size(); i++) {
            var chunk = chunks.get(i);
            int inserted = jdbc.sql("""
                    INSERT INTO chunk (id, owner_id, course_id, version_id, ordinal, page_start, page_end,
                                                content, embedding_model, embedding)
                    SELECT :id, d.owner_id, d.course_id, v.id, :ordinal, :pageStart, :pageEnd,
                           :content, :model, CAST(:embedding AS vector)
                    FROM document_version v JOIN document d ON d.id = v.document_id WHERE v.id = :version
                    """)
                    .param("id", UUID.randomUUID())
                    .param("ordinal", chunk.ordinal())
                    .param("pageStart", chunk.pageStart())
                    .param("pageEnd", chunk.pageEnd())
                    .param("content", chunk.content())
                    .param("model", model)
                    .param("embedding", literal(vectors.get(i)))
                    .param("version", versionId)
                    .update();
            if (inserted != 1) {
                throw new IllegalStateException("Document supprimé pendant l'indexation");
            }
        }
    }

    static String literal(float[] vector) {
        return Arrays.toString(vector);
    }
}
```

```java
// fichier: backend/src/main/java/fr/studyhub/rag/DocumentIndexer.java
package fr.studyhub.rag;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import fr.studyhub.ingestion.PdfPageExtractor;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.stereotype.Service;

@Service
public class DocumentIndexer {

    static final String EMBEDDING_MODEL = "qwen3-embedding:0.6b";
    private static final int BATCH_SIZE = 32;

    private final EmbeddingModel embeddings;
    private final ChunkStore store;
    private final PageAwareChunker chunker = new PageAwareChunker(1800, 200);

    DocumentIndexer(EmbeddingModel embeddings, ChunkStore store) {
        this.embeddings = embeddings;
        this.store = store;
    }

    /** Sans @Transactional : les embeddings durent longtemps, seule l'écriture finale est transactionnelle. */
    public int index(UUID versionId, List<PdfPageExtractor.Page> pages) {
        var chunks = chunker.chunk(pages);
        var texts = chunks.stream().map(PageAwareChunker.Chunk::content).toList();
        var vectors = new ArrayList<float[]>();
        for (int from = 0; from < texts.size(); from += BATCH_SIZE) {
            vectors.addAll(embeddings.embed(texts.subList(from, Math.min(from + BATCH_SIZE, texts.size()))));
        }
        store.replace(versionId, EMBEDDING_MODEL, chunks, vectors);
        return chunks.size();
    }
}
```

`EMBEDDING_MODEL` doit être égal à `spring.ai.ollama.embedding.model` : un test de démarrage le vérifie. C'est une constante parce que changer ce nom impose une réindexation.
