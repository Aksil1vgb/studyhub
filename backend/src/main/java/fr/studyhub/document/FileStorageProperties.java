package fr.studyhub.document;

import java.nio.file.Path;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

@ConfigurationProperties("studyhub.files")
record FileStorageProperties(Path directory, DataSize maxSize) {
}
