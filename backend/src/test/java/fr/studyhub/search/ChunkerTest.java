package fr.studyhub.search;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.stream.IntStream;

import fr.studyhub.ingestion.PageView;
import fr.studyhub.ingestion.Section;

import org.junit.jupiter.api.Test;

class ChunkerTest {

    private static PageView page(int number, String content) {
        return new PageView(number, content, false, false);
    }

    private static String sentences(String word, int count) {
        return "Une phrase sur %s. ".formatted(word).repeat(count).strip();
    }

    @Test
    void coupeAvantUnTitreEtDonneLeChapitre() {
        var chunks = Chunker.split(
                List.of(page(1, "1 Processus\n" + sentences("les processus", 40)),
                        page(2, "1.1 États\n" + sentences("les états", 60)), page(3, " ")),
                List.of(new Section(1, "1 Processus", 1), new Section(2, "1.1 États", 2)));
        assertThat(chunks.getFirst().section()).isEqualTo("1 Processus");
        assertThat(chunks.getFirst().pageEnd()).isEqualTo(1);
        assertThat(chunks.get(1).section()).isEqualTo("1 Processus › 1.1 États");
        assertThat(chunks.get(1).content()).startsWith("1.1 États");
        assertThat(chunks).allSatisfy(c -> assertThat(c.content().length()).isBetween(1, Chunker.MAX_CHARACTERS));
        assertThat(chunks.getLast().pageStart()).isEqualTo(2);
    }

    @Test
    void nePerdRienEtRecouvreLesCoupures() {
        String text = IntStream.range(0, 900).mapToObj(i -> "mot" + i + (i % 12 == 0 ? "." : ""))
                .reduce((a, b) -> a + " " + b).orElseThrow();
        var chunks = Chunker.split(List.of(page(4, text)), List.of());
        assertThat(chunks).hasSizeGreaterThan(2).allSatisfy(c -> assertThat(c.section()).isEmpty());
        for (int i = 0; i < 900; i++) {
            String word = "mot" + i;
            assertThat(chunks).anySatisfy(c -> assertThat(c.content().split("[ .]+")).contains(word));
        }
        assertThat(chunks.get(1).content().split(" ")[0]).isSubstringOf(chunks.get(0).content());
    }

    @Test
    void limiteLeNombreDeDiapositivesParPassage() {
        var chunks = Chunker.split(IntStream.rangeClosed(1, 8).mapToObj(i -> page(i, "Diapo " + i)).toList(), List.of());
        assertThat(chunks).extracting(Chunker.Chunk::pageStart).containsExactly(1, 4, 7);
        assertThat(chunks).extracting(Chunker.Chunk::pageEnd).containsExactly(3, 6, 8);
    }

    @Test
    void accepteUnTexteSansEspaceEtUnDocumentVide() {
        assertThat(Chunker.split(List.of(page(1, "x".repeat(5000))), List.of())).hasSize(3);
        assertThat(Chunker.split(List.of(page(1, "")), List.of(new Section(1, "Titre", 1)))).isEmpty();
    }
}
