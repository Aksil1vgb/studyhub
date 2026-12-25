package fr.studyhub.progress;

import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.activity.ActivityService;
import fr.studyhub.activity.StudyTime;
import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.course.CourseView;
import fr.studyhub.flashcard.CardCalendar;
import fr.studyhub.resource.Evaluation;
import fr.studyhub.resource.EvaluationSource;
import fr.studyhub.resource.Skill;

import org.springframework.stereotype.Service;

/** Réunit ce qui est réellement enregistré. Rien n'est estimé, et rien n'est conservé : tout se recalcule. */
@Service
class ProgressService {

    static final int WEEKS = 8;
    static final int PLANNED_DAYS = 7;
    private static final int MISSES = 30;

    record Score(double points, int answers) {
    }

    /** {@code cards} est nul si le cours n'a aucune carte gardée. */
    record CourseProgress(UUID courseId, String title, UUID subjectId, Standing standing, Map<Skill, Score> skills, long seconds,
            CardCalendar.CourseCards cards) {
    }

    /** {@code start} : un lundi. */
    record Week(LocalDate start, double points, int answers, long seconds) {
    }

    /** Question ou exercice raté au moins deux fois de suite, jusqu'à la dernière. */
    record Miss(UUID courseId, UUID itemId, Skill skill, String title, int times, Instant lastAt) {
    }

    record Progress(List<CourseProgress> courses, List<Week> weeks, List<Miss> misses, List<CardCalendar.DayCards> planned) {
    }

    private final List<EvaluationSource> sources;
    private final ActivityService activity;
    private final CardCalendar cards;
    private final CourseService courses;
    private final CurrentUser currentUser;

    ProgressService(List<EvaluationSource> sources, ActivityService activity, CardCalendar cards, CourseService courses,
            CurrentUser currentUser) {
        this.sources = sources;
        this.activity = activity;
        this.cards = cards;
        this.courses = courses;
        this.currentUser = currentUser;
    }

    /** Cours des matières non archivées. */
    Progress all(ZoneId zone) {
        return progress(courses.listActive(), null, zone);
    }

    Progress of(UUID courseId, ZoneId zone) {
        return progress(List.of(courses.get(courseId)), courseId, zone);
    }

    /** {@code only} : le seul cours à lire, ou nul. */
    private Progress progress(List<CourseView> chosen, UUID only, ZoneId zone) {
        UUID owner = currentUser.id();
        LocalDate today = LocalDate.now(zone);
        Map<UUID, List<Evaluation>> evaluations = new HashMap<>();
        chosen.forEach(course -> evaluations.put(course.id(), new ArrayList<>()));
        sources.stream().flatMap(source -> source.evaluations(owner, only).stream())
                .filter(e -> evaluations.containsKey(e.courseId())).forEach(e -> evaluations.get(e.courseId()).add(e));
        List<StudyTime> times = activity.since(LocalDate.EPOCH).stream()
                .filter(time -> evaluations.containsKey(time.courseId())).toList();
        Map<UUID, Long> seconds = times.stream()
                .collect(Collectors.groupingBy(StudyTime::courseId, Collectors.summingLong(StudyTime::seconds)));
        Map<UUID, CardCalendar.CourseCards> byCourse = cards.byCourse(owner, today).stream()
                .collect(Collectors.toMap(CardCalendar.CourseCards::courseId, c -> c));

        List<Evaluation> all = evaluations.values().stream().flatMap(List::stream).toList();
        return new Progress(
                chosen.stream().map(course -> course(course, evaluations.get(course.id()), seconds.getOrDefault(course.id(), 0L),
                        byCourse.get(course.id()), today, zone)).toList(),
                weeks(all, times, today, zone), misses(all),
                cards.planned(owner, today, today.plusDays(PLANNED_DAYS - 1)).stream()
                        .filter(day -> evaluations.containsKey(day.courseId())).toList());
    }

    private static CourseProgress course(CourseView course, List<Evaluation> evaluations, long seconds,
            CardCalendar.CourseCards cards, LocalDate today, ZoneId zone) {
        Map<Skill, Score> skills = new EnumMap<>(Skill.class);
        evaluations.forEach(e -> skills.merge(e.skill(), new Score(e.score(), 1),
                (a, b) -> new Score(a.points() + b.points(), a.answers() + b.answers())));
        return new CourseProgress(course.id(), course.title(), course.subjectId(),
                Standing.of(evaluations, seconds > 0, cards == null ? 0 : cards.late(), cards == null ? null : cards.lastReview(),
                        today, zone),
                skills, seconds, cards);
    }

    /** Semaines sans activité comprises, la plus ancienne d'abord. */
    static List<Week> weeks(List<Evaluation> evaluations, List<StudyTime> times, LocalDate today, ZoneId zone) {
        LocalDate first = monday(today).minusWeeks(WEEKS - 1);
        Instant from = first.atStartOfDay(zone).toInstant();
        Map<LocalDate, List<Evaluation>> byWeek = evaluations.stream().filter(e -> !e.at().isBefore(from))
                .collect(Collectors.groupingBy(e -> monday(e.at().atZone(zone).toLocalDate())));
        List<Week> weeks = new ArrayList<>();
        for (int i = 0; i < WEEKS; i++) {
            LocalDate start = first.plusWeeks(i);
            List<Evaluation> answers = byWeek.getOrDefault(start, List.of());
            weeks.add(new Week(start, answers.stream().mapToDouble(Evaluation::score).sum(), answers.size(),
                    times.stream().filter(time -> monday(time.day()).equals(start)).mapToLong(StudyTime::seconds).sum()));
        }
        return weeks;
    }

    private static LocalDate monday(LocalDate day) {
        return day.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
    }

    /** Les plus souvent ratés d'abord. Une réussite, même partielle, remet le compte à zéro. */
    static List<Miss> misses(List<Evaluation> evaluations) {
        return evaluations.stream().filter(e -> e.itemId() != null).collect(Collectors.groupingBy(Evaluation::itemId)).values()
                .stream().map(answers -> {
                    List<Evaluation> latest = answers.stream().sorted(Comparator.comparing(Evaluation::at).reversed()).toList();
                    int times = (int) latest.stream().takeWhile(e -> e.score() == 0).count();
                    Evaluation last = latest.getFirst();
                    return new Miss(last.courseId(), last.itemId(), last.skill(), last.title(), times, last.at());
                }).filter(miss -> miss.times() >= 2)
                .sorted(Comparator.comparingInt(Miss::times).thenComparing(Miss::lastAt).reversed()).limit(MISSES).toList();
    }
}
