package fr.studyhub.activity;

import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;

import fr.studyhub.auth.CurrentUser;
import fr.studyhub.course.CourseService;
import fr.studyhub.shared.InvalidRequestException;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@Transactional
public class ActivityService {

    private final JdbcClient jdbc;
    private final CourseService courses;
    private final CurrentUser currentUser;

    ActivityService(JdbcClient jdbc, CourseService courses, CurrentUser currentUser) {
        this.jdbc = jdbc;
        this.courses = courses;
        this.currentUser = currentUser;
    }

    /** {@code day} est le jour vu par l'utilisateur, dont le fuseau peut différer de celui du serveur. */
    void add(UUID courseId, LocalDate day, int seconds) {
        if (Math.abs(ChronoUnit.DAYS.between(LocalDate.now(ZoneOffset.UTC), day)) > 1) {
            throw new InvalidRequestException("La date de cet ordinateur semble incorrecte.");
        }
        courses.get(courseId);
        jdbc.sql("""
                insert into study_time (owner_id, course_id, day, seconds) values (:owner, :course, :day, :seconds)
                on conflict (course_id, day) do update
                set seconds = least(86400, study_time.seconds + excluded.seconds)
                """)
                .param("owner", currentUser.id()).param("course", courseId).param("day", day)
                .param("seconds", seconds).update();
    }

    @Transactional(readOnly = true)
    public List<StudyTime> since(LocalDate day) {
        return jdbc.sql("""
                select course_id, day, seconds from study_time
                where owner_id = :owner and day >= :day order by day, course_id
                """)
                .param("owner", currentUser.id()).param("day", day).query(StudyTime.class).list();
    }
}
