package fr.studyhub.course;

import java.util.Collection;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import fr.studyhub.subject.CourseCounter;

import org.springframework.stereotype.Component;

@Component
class JpaCourseCounter implements CourseCounter {

    private final CourseRepository courses;

    JpaCourseCounter(CourseRepository courses) {
        this.courses = courses;
    }

    @Override
    public Map<UUID, Long> countBySubject(Collection<UUID> subjectIds) {
        if (subjectIds.isEmpty()) {
            return Map.of();
        }
        return courses.countBySubject(subjectIds).stream().collect(Collectors.toMap(
                CourseRepository.SubjectCount::getSubjectId, CourseRepository.SubjectCount::getTotal));
    }
}
