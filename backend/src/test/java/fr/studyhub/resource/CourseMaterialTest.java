package fr.studyhub.resource;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Arrays;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;

import fr.studyhub.ingestion.PageView;

import org.junit.jupiter.api.Test;

class CourseMaterialTest {

    @Test
    void gardeLaDerniereEtapeDUneDiapoAnimee() {
        assertThat(kept("Parcours\nÉtape A\n1/82", "Parcours\nÉtape A\nÉtape B\n2/82", "Parcours\nÉtape A\nÉtape B\nÉtape C\n3/82",
                "Autre titre\nÉtape A\n4/82")).containsExactly(3, 4);
        // Même contenu répété, et numéro seul sur sa ligne.
        assertThat(kept("Plan\n1", "Plan\n2")).containsExactly(2);
        // Une ligne modifiée n'est pas une étape de la même diapo.
        assertThat(kept("Pile : A", "Pile : A B")).containsExactly(1, 2);
        assertThat(kept("", "Texte")).containsExactly(1, 2);
    }

    private static List<Integer> kept(String... contents) {
        AtomicInteger number = new AtomicInteger();
        return CourseMaterial.finalSlides(Arrays.stream(contents)
                .map(content -> new PageView(number.incrementAndGet(), content, false, false)).toList())
                .stream().map(PageView::number).toList();
    }
}
