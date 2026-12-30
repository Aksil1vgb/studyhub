package fr.studyhub.backup;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Path;

import fr.studyhub.auth.CurrentUser;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Sauvegarde")
@RestController
@RequestMapping("/api/backup")
class BackupController {

    private static final String ZIP = "application/zip";

    record Prepared(long sizeBytes) {
    }

    private final BackupService backups;
    private final PhoneImporter phone;
    private final CurrentUser currentUser;

    BackupController(BackupService backups, PhoneImporter phone, CurrentUser currentUser) {
        this.backups = backups;
        this.phone = phone;
        this.currentUser = currentUser;
    }

    @Operation(summary = "État de la sauvegarde ou de la restauration")
    @GetMapping
    BackupService.Status status() throws IOException {
        return backups.status();
    }

    /** Préparation séparée du téléchargement : une erreur s'affiche au lieu de donner un fichier incomplet. */
    @Operation(summary = "Prépare une sauvegarde complète")
    @PostMapping
    Prepared prepare() throws IOException {
        return new Prepared(backups.prepare());
    }

    /** Sans nom de fichier : l'interface y met la date du jour, que le serveur ne connaît pas dans le fuseau de l'utilisateur. */
    @Operation(summary = "Télécharge la sauvegarde préparée")
    @GetMapping("/file")
    ResponseEntity<Resource> file() {
        Path file = backups.prepared();
        backups.recordDownload();
        return download(file, ContentDisposition.attachment().build());
    }

    /** L'archive est le corps de la requête, lu au fil de l'eau : elle peut dépasser la taille d'un document. */
    @Operation(summary = "Remplace toutes les données par celles d'une sauvegarde")
    @PostMapping(path = "/restore", consumes = ZIP)
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void restore(InputStream content) throws IOException {
        backups.restore(content);
    }

    @Operation(summary = "Ajoute le travail fait sur le téléphone, sans rien remplacer")
    @PostMapping("/phone")
    PhoneImporter.Result addPhoneProgress(@RequestBody PhoneFile file) {
        return phone.add(currentUser.id(), file);
    }

    @Operation(summary = "Télécharge la copie faite avant la dernière restauration")
    @GetMapping("/safety-copy")
    ResponseEntity<Resource> safetyCopy() {
        return download(backups.safetyCopy(),
                ContentDisposition.attachment().filename("studyhub-avant-restauration.zip").build());
    }

    @Operation(summary = "Supprime cette copie")
    @DeleteMapping("/safety-copy")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteSafetyCopy() throws IOException {
        backups.deleteSafetyCopy();
    }

    private static ResponseEntity<Resource> download(Path file, ContentDisposition disposition) {
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition.toString())
                .header(HttpHeaders.CONTENT_TYPE, ZIP).body(new FileSystemResource(file));
    }
}
