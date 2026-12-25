package fr.studyhub.visual;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import fr.studyhub.visual.AutomatonConfig.State;
import fr.studyhub.visual.AutomatonConfig.Transition;
import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;

class AutomatonConfigTest {

    private static AutomatonConfig config(String initial, Transition... transitions) {
        return new AutomatonConfig("Question", List.of("a"),
                List.of(new State("q0", "q0", false), new State("q1", "q1", true)), initial, List.of(transitions));
    }

    @Test
    void controle_la_forme_puis_le_sens() {
        var valid = config("q0", new Transition("q0", "a", "q1"));
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            assertThat(factory.getValidator().validate(valid)).isEmpty();
            assertThat(factory.getValidator().validate(config("q0", new Transition("q0", "ab", "q1")))).hasSize(1);
        }
        assertThat(valid.semanticErrors()).isEmpty();
        assertThat(config("zz").semanticErrors()).hasSize(1);
        assertThat(config("q0", new Transition("q0", "a", "q1"), new Transition("q0", "a", "q0")).semanticErrors())
                .singleElement().asString().contains("non déterministe");
    }
}
