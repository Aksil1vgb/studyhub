package fr.studyhub.ai;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class ModelTextTest {

    @Test
    void gardeLesCommandesLatexMalEcrites() {
        assertThat(ModelText.keepLatex("""
                {"a":"\\frac{1}{2} \\alpha \\to"}""")).isEqualTo("""
                {"a":"\\\\frac{1}{2} \\\\alpha \\\\to"}""");
    }

    @Test
    void neToucheNiAuJsonCorrectNiAuxFinsDeLigne() {
        String json = """
                {"a":"ligne\\nune \\\\frac \\t\\"cité\\" \\u00e9\\nfin"}""";
        assertThat(ModelText.keepLatex(json)).isEqualTo(json);
    }
}
