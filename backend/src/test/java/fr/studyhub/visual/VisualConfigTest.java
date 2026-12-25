package fr.studyhub.visual;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;

class VisualConfigTest {

    @Test
    void reconnaitUneSuiteQuiDistingueFifoEtLru() {
        assertThat(new VisualConfig.Paging(List.of(1, 2, 3, 4, 4, 4, 4), 3).comparesPolicies()).isFalse();
        assertThat(new VisualConfig.Paging(List.of(1, 2, 3, 1, 4), 3).comparesPolicies()).isTrue();
        assertThat(new VisualConfig.Paging(List.of(1, 2, 1, 2), 3).comparesPolicies()).isFalse();
    }
}
