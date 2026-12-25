package fr.studyhub;

import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;

class ArchitectureTest {

    @Test
    void lesModulesNUtilisentQueLeursInterfacesPubliques() {
        ApplicationModules.of(StudyHubApplication.class).verify();
    }
}
