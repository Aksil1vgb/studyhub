package fr.studyhub.exam;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.course.CourseView;
import fr.studyhub.exercise.Difficulty;
import fr.studyhub.exercise.ExerciseBank;
import fr.studyhub.exercise.ExerciseResult;
import fr.studyhub.quiz.Level;
import fr.studyhub.quiz.QuestionBank;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.stereotype.Service;

@Service
class ExamService {

    /** @param difficulty nulle : toutes, même les exercices dont la difficulté n'est pas estimée */
    record Request(String title, Set<UUID> courseIds, int questions, Set<Level> levels, int exercises, Difficulty difficulty,
            int minutes, boolean shuffled) {
    }

    private final ExamStore store;
    private final QuestionBank questions;
    private final ExerciseBank exercises;
    private final CourseService courses;
    private final CurrentUser currentUser;

    ExamService(ExamStore store, QuestionBank questions, ExerciseBank exercises, CourseService courses, CurrentUser currentUser) {
        this.store = store;
        this.questions = questions;
        this.exercises = exercises;
        this.courses = courses;
        this.currentUser = currentUser;
    }

    List<Exam> list() {
        store.finishOverdue(currentUser.id());
        return store.list(currentUser.id());
    }

    Exam get(UUID id) {
        store.finishOverdue(currentUser.id());
        return store.get(currentUser.id(), id);
    }

    /** Ce qu'un examen peut contenir, par cours des matières non archivées. Un cours sans question ni exercice est absent. */
    List<ExamController.Pool> pool() {
        Map<UUID, Map<Level, Integer>> levels = questions.counts(currentUser.id());
        Map<UUID, List<ExerciseBank.Count>> difficulties = exercises.counts(currentUser.id()).stream()
                .collect(Collectors.groupingBy(ExerciseBank.Count::courseId));
        return courses.listActive().stream()
                .filter(course -> levels.containsKey(course.id()) || difficulties.containsKey(course.id()))
                .map(course -> ExamController.Pool.of(course, levels.getOrDefault(course.id(), Map.of()),
                        difficulties.getOrDefault(course.id(), List.of()))).toList();
    }

    Exam start(Request request) {
        UUID owner = currentUser.id();
        store.finishOverdue(owner);
        List<CourseView> chosen = new ArrayList<>(courses.listActive().stream()
                .filter(course -> request.courseIds().contains(course.id())).toList());
        if (chosen.size() != request.courseIds().size()) {
            throw new InvalidRequestException("Un des cours choisis n'existe plus ou sa matière est archivée. Recharge la page.");
        }
        // Au hasard, pour que le même cours ne soit pas toujours le mieux servi.
        Collections.shuffle(chosen);
        Set<UUID> given = store.given(owner);
        List<ExamStore.NewItem> items = new ArrayList<>();
        items.addAll(gather(chosen, request.questions(), request.shuffled(), "question", course ->
                questions.draw(owner, course.id(), request.levels(), request.questions(), given).stream()
                        .map(q -> new ExamStore.NewItem(course.id(), course.title(), q.questionId(), q.question(), null)).toList()));
        items.addAll(gather(chosen, request.exercises(), request.shuffled(), "exercice", course ->
                exercises.draw(owner, course.id(), request.difficulty(), request.exercises(), given).stream()
                        .map(e -> new ExamStore.NewItem(course.id(), course.title(), null, null, e)).toList()));
        if (items.isEmpty()) {
            throw new InvalidRequestException("Demande au moins une question ou un exercice.");
        }
        return store.get(owner, store.start(owner, request.title().strip(), request.minutes(), items));
    }

    Exam answer(UUID id, int number, List<Integer> chosen, String answer) {
        store.answer(currentUser.id(), id, number, chosen, answer);
        return store.get(currentUser.id(), id);
    }

    Exam finish(UUID id) {
        store.finish(currentUser.id(), id);
        return store.get(currentUser.id(), id);
    }

    Exam evaluate(UUID id, int number, ExerciseResult result) {
        store.finishOverdue(currentUser.id());
        store.evaluate(currentUser.id(), id, number, result.score());
        return store.get(currentUser.id(), id);
    }

    void delete(UUID id) {
        store.delete(currentUser.id(), id);
    }

    /** Un par cours à tour de rôle, jusqu'à {@code count}. Mélangés, ou regroupés par cours. */
    private static List<ExamStore.NewItem> gather(List<CourseView> courses, int count, boolean shuffled, String word,
            Function<CourseView, List<ExamStore.NewItem>> draw) {
        if (count == 0) {
            return List.of();
        }
        List<List<ExamStore.NewItem>> available = courses.stream().map(draw).toList();
        int found = available.stream().mapToInt(List::size).sum();
        if (found < count) {
            throw new InvalidRequestException("Ces choix ne donnent que %d %s%s sur %d. Diminue le nombre ou ajoute un cours."
                    .formatted(found, word, found > 1 ? "s" : "", count));
        }
        List<ExamStore.NewItem> gathered = new ArrayList<>();
        for (int round = 0; gathered.size() < count; round++) {
            for (List<ExamStore.NewItem> items : available) {
                if (round < items.size() && gathered.size() < count) {
                    gathered.add(items.get(round));
                }
            }
        }
        if (shuffled) {
            Collections.shuffle(gathered);
            return gathered;
        }
        return available.stream().flatMap(List::stream).filter(gathered::contains).toList();
    }
}
