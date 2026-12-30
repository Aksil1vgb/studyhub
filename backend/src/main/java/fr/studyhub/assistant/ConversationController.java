package fr.studyhub.assistant;

import java.net.URI;
import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.ai.AiMode;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@Tag(name = "Assistant")
@RestController
@RequestMapping("/api/conversations")
class ConversationController {

    private static final String QUESTION_MISSING = "Écris ta question.";
    /** Une question plus longue ne tiendrait pas dans la mémoire de travail du modèle avec sa réponse. */
    private static final int QUESTION_LENGTH = 8000;
    private static final String QUESTION_TOO_LONG = "Ta question dépasse 8 000 caractères. Garde seulement l'extrait utile.";

    record StartRequest(UUID courseId, UUID subjectId,
            @NotBlank(message = QUESTION_MISSING) @Size(max = QUESTION_LENGTH, message = QUESTION_TOO_LONG) String question) {
    }

    record QuestionRequest(
            @NotBlank(message = QUESTION_MISSING) @Size(max = QUESTION_LENGTH, message = QUESTION_TOO_LONG) String question) {
    }

    record UpdateRequest(
            @NotBlank(message = "Donne un titre à la conversation.") @Size(max = 200, message = "200 caractères au maximum.") String title,
            UUID courseId, UUID subjectId) {
    }

    /**
     * @param mode         {@code LOCAL} s'il manque
     * @param model        modèle installé. Facultatif en ligne ; en mode automatique, le modèle par défaut le remplace
     * @param cloudModelId modèle en ligne, obligatoire en mode {@code CLOUD}
     * @param documents    répondre seulement d'après les documents validés
     * @param wholeHistory en ligne, envoyer aussi les échanges sans cours restés sur l'ordinateur. Non s'il manque
     */
    record AnswerRequest(AiMode mode, String model, UUID cloudModelId, boolean thinking, boolean documents,
            Boolean wholeHistory) {
        AnswerRequest {
            mode = mode == null ? AiMode.LOCAL : mode;
            wholeHistory = Boolean.TRUE.equals(wholeHistory);
        }
    }

    private final ConversationService conversations;
    private final AnswerService answers;

    ConversationController(ConversationService conversations, AnswerService answers) {
        this.conversations = conversations;
        this.answers = answers;
    }

    @Operation(summary = "Conversations, la plus récente d'abord")
    @GetMapping
    List<ConversationView> list() {
        return conversations.list();
    }

    @Operation(summary = "Une conversation et ses messages")
    @GetMapping("/{id}")
    ConversationService.Details get(@PathVariable UUID id) {
        return conversations.get(id);
    }

    @Operation(summary = "Crée une conversation")
    @PostMapping
    ResponseEntity<ConversationService.Details> start(@Valid @RequestBody StartRequest body) {
        var created = conversations.start(body.courseId(), body.subjectId(), body.question());
        return ResponseEntity.created(URI.create("/api/conversations/" + created.conversation().id())).body(created);
    }

    @Operation(summary = "Pose une question, sans y répondre encore")
    @PostMapping("/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    ConversationService.Details ask(@PathVariable UUID id, @Valid @RequestBody QuestionRequest body) {
        return conversations.ask(id, body.question());
    }

    /**
     * Événements : {@code searching} puis {@code preparing} (recherche dans les documents, puis lecture par le modèle),
     * {@code route} (modèle choisi), {@code thinking} (réflexion en cours), {@code token} (morceau de texte), puis
     * {@code done} ou {@code error}. L'erreur {@code CLOUD_NOT_ALLOWED} donne les cours à autoriser : rien n'est parti. La réponse enregistrée se relit ensuite avec la conversation.
     * Fermer le flux n'arrête pas la rédaction.
     */
    @Operation(summary = "Rédige la réponse et l'envoie au fil de l'eau (SSE)")
    @PostMapping(path = "/{id}/answer", produces = {MediaType.TEXT_EVENT_STREAM_VALUE, MediaType.APPLICATION_PROBLEM_JSON_VALUE})
    SseEmitter answer(@PathVariable UUID id, @Valid @RequestBody AnswerRequest body) {
        return answers.answer(id, body);
    }

    /** Mêmes événements que pour {@code POST}. Le premier {@code token} contient tout le texte déjà écrit. */
    @Operation(summary = "Suit la réponse en cours (SSE), ou 204 s'il n'y en a pas")
    @GetMapping(path = "/{id}/answer", produces = {MediaType.TEXT_EVENT_STREAM_VALUE, MediaType.APPLICATION_PROBLEM_JSON_VALUE})
    ResponseEntity<SseEmitter> follow(@PathVariable UUID id) {
        return answers.follow(id).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @Operation(summary = "Arrête la réponse en cours et garde son début")
    @PostMapping("/{id}/stop")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void stop(@PathVariable UUID id) {
        conversations.stop(id);
    }

    @Operation(summary = "Renomme une conversation ou change ses cours")
    @PutMapping("/{id}")
    ConversationView update(@PathVariable UUID id, @Valid @RequestBody UpdateRequest body) {
        return conversations.update(id, body.title(), body.courseId(), body.subjectId());
    }

    @Operation(summary = "Supprime une conversation")
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        conversations.delete(id);
    }
}
