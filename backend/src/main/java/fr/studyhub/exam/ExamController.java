package fr.studyhub.exam;

import java.time.Duration;
import java.time.Instant;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;

import fr.studyhub.course.CourseView;
import fr.studyhub.exercise.Difficulty;
import fr.studyhub.exercise.ExerciseBank;
import fr.studyhub.exercise.ExerciseResult;
import fr.studyhub.exercise.Solution;
import fr.studyhub.quiz.Level;
import fr.studyhub.quiz.QuestionView;
import fr.studyhub.resource.Origin;
import fr.studyhub.resource.Skill;
import fr.studyhub.resource.Source;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Examens blancs")
@RestController
@RequestMapping("/api/exams")
class ExamController {

    // PostgreSQL refuse le caractère NUL dans un texte.
    private static final String NO_NUL = "[^\\x00]*";
    private static final String BAD_CHARACTER = "Caractère non pris en charge.";
    /** En dessous de cette part des points, un cours est conseillé à la révision. */
    private static final double WEAK = 0.6;

    /** {@code unrated} : exercices dont la difficulté n'est pas estimée. */
    record Pool(UUID courseId, String title, UUID subjectId, Map<Level, Integer> questions, Map<Difficulty, Integer> exercises,
            int unrated) {

        static Pool of(CourseView course, Map<Level, Integer> questions, List<ExerciseBank.Count> counts) {
            Map<Difficulty, Integer> exercises = new TreeMap<>();
            int unrated = 0;
            for (ExerciseBank.Count count : counts) {
                if (count.difficulty() == null) {
                    unrated = count.exercises();
                } else {
                    exercises.put(count.difficulty(), count.exercises());
                }
            }
            return new Pool(course.id(), course.title(), course.subjectId(), questions, exercises, unrated);
        }
    }

    record ExamRequest(
            @NotBlank(message = "Donne un titre.") @Size(max = 200, message = "200 caractères au maximum.")
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String title,
            @NotEmpty(message = "Choisis au moins un cours.") Set<@NotNull UUID> courseIds,
            @Min(value = 0, message = "Le nombre ne peut pas être négatif.") @Max(value = 60, message = "60 questions au maximum.")
            int questions,
            @NotNull Set<@NotNull Level> levels,
            @Min(value = 0, message = "Le nombre ne peut pas être négatif.") @Max(value = 10, message = "10 exercices au maximum.")
            int exercises,
            Difficulty difficulty,
            @Min(value = 1, message = "Une minute au minimum.") @Max(value = 600, message = "10 heures au maximum.") int minutes,
            boolean shuffled) {

        ExamService.Request toRequest() {
            return new ExamService.Request(title, courseIds, questions, levels, exercises, difficulty, minutes, shuffled);
        }
    }

    /** {@code chosen} pour une question, {@code answer} pour un exercice. */
    record AnswerRequest(@Size(max = 10) List<@NotNull Integer> chosen,
            @Size(max = 20000, message = "20 000 caractères au maximum.")
            @Pattern(regexp = NO_NUL, message = BAD_CHARACTER) String answer) {
    }

    record ResultRequest(@NotNull ExerciseResult result) {
    }

    /**
     * @param secondsLeft calculé par le serveur, dont l'horloge peut différer de celle de la page. Nul une fois terminé
     * @param grade       sur 20, nulle tant que tout n'est pas évalué
     * @param pending     exercices qui restent à évaluer
     */
    record Summary(UUID id, String title, int minutes, Instant startedAt, Instant finishedAt, Long secondsLeft, int questions,
            int exercises, int answered, Double grade, int pending) {

        static Summary of(Exam exam) {
            int questions = (int) exam.items().stream().filter(item -> item.question() != null).count();
            return new Summary(exam.id(), exam.title(), exam.minutes(), exam.startedAt(), exam.finishedAt(),
                    exam.finishedAt() != null ? null : Math.max(0, Duration.between(Instant.now(), exam.deadline()).toSeconds()),
                    questions, exam.items().size() - questions, (int) exam.items().stream().filter(Exam.Item::answered).count(),
                    exam.grade(), exam.pending());
        }
    }

    /** Énoncé d'un exercice. Le document d'origine et la correction ne sont donnés qu'après l'examen. */
    record ExerciseView(UUID exerciseId, String title, String statement, Difficulty difficulty, Origin origin, boolean edited,
            Source source, Solution solution) {
    }

    /** {@code question} ou {@code exercise} est nul. {@code result} : évaluation de l'exercice par la personne. */
    record ItemView(int number, UUID courseId, String course, QuestionView question, ExerciseView exercise, String answer,
            ExerciseResult result) {

        static ItemView of(Exam.Item item, boolean finished) {
            if (item.question() != null) {
                return new ItemView(item.number(), item.courseId(), item.course(), QuestionView.of(item.number(), item.itemId(),
                        item.question(), item.chosen(), finished ? item.score() == 1 : null), null, item.answer(), null);
            }
            ExerciseBank.Given given = item.exercise();
            return new ItemView(item.number(), item.courseId(), item.course(), null, new ExerciseView(item.itemId(),
                    given.title(), given.statement(), given.difficulty(), given.origin(), given.edited(),
                    finished ? given.source() : null, finished ? given.solution() : null), item.answer(), item.result());
        }
    }

    /** Points déjà attribués. {@code total} ne compte que ce qui est évalué. */
    record CoursePart(UUID courseId, String title, double points, int total, boolean weak) {
    }

    record SkillPart(Skill skill, double points, int total) {
    }

    /** {@code courses} et {@code skills} : analyse, vide pendant l'examen. */
    record ExamView(Summary summary, double points, int total, List<CoursePart> courses, List<SkillPart> skills,
            List<ItemView> items) {

        static ExamView of(Exam exam) {
            boolean finished = exam.finishedAt() != null;
            List<Exam.Item> scored = exam.items().stream().filter(item -> finished && item.score() != null).toList();
            return new ExamView(Summary.of(exam), exam.points(), exam.total(),
                    grouped(scored, item -> item.courseId() == null ? item.course() : item.courseId(), new LinkedHashMap<>()).values().stream()
                            .map(items -> new CoursePart(items.getFirst().courseId(), items.getFirst().course(), points(items),
                                    total(items), points(items) < WEAK * total(items))).toList(),
                    grouped(scored, Exam.Item::skill, new EnumMap<>(Skill.class)).values().stream()
                            .map(items -> new SkillPart(items.getFirst().skill(), points(items), total(items))).toList(),
                    exam.items().stream().map(item -> ItemView.of(item, finished)).toList());
        }

        private static <K> Map<K, List<Exam.Item>> grouped(List<Exam.Item> items, Function<Exam.Item, K> key,
                Map<K, List<Exam.Item>> empty) {
            return items.stream().collect(Collectors.groupingBy(key, () -> empty, Collectors.toList()));
        }

        private static double points(List<Exam.Item> items) {
            return items.stream().mapToDouble(Exam.Item::points).sum();
        }

        private static int total(List<Exam.Item> items) {
            return items.stream().mapToInt(Exam.Item::total).sum();
        }
    }

    private final ExamService exams;

    ExamController(ExamService exams) {
        this.exams = exams;
    }

    @Operation(summary = "Examens, le plus récent d'abord")
    @GetMapping
    List<Summary> list() {
        return exams.list().stream().map(Summary::of).toList();
    }

    @Operation(summary = "Questions et exercices disponibles par cours")
    @GetMapping("/pool")
    List<Pool> pool() {
        return exams.pool();
    }

    /** Le chronomètre part tout de suite. */
    @Operation(summary = "Compose et démarre un examen")
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ExamView start(@Valid @RequestBody ExamRequest body) {
        return ExamView.of(exams.start(body.toRequest()));
    }

    @Operation(summary = "Un examen, sans correction tant qu'il n'est pas terminé")
    @GetMapping("/{id}")
    ExamView get(@PathVariable UUID id) {
        return ExamView.of(exams.get(id));
    }

    /** Se modifie jusqu'à la fin, comme sur une copie. */
    @Operation(summary = "Enregistre une réponse")
    @PutMapping("/{id}/answers/{number}")
    ExamView answer(@PathVariable UUID id, @PathVariable int number, @Valid @RequestBody AnswerRequest body) {
        return ExamView.of(exams.answer(id, number, body.chosen(), body.answer()));
    }

    @Operation(summary = "Termine l'examen et corrige les QCM")
    @PostMapping("/{id}/finish")
    ExamView finish(@PathVariable UUID id) {
        return ExamView.of(exams.finish(id));
    }

    @Operation(summary = "Enregistre l'évaluation d'un exercice après l'examen")
    @PutMapping("/{id}/results/{number}")
    ExamView evaluate(@PathVariable UUID id, @PathVariable int number, @Valid @RequestBody ResultRequest body) {
        return ExamView.of(exams.evaluate(id, number, body.result()));
    }

    @Operation(summary = "Supprime un examen")
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id) {
        exams.delete(id);
    }
}
