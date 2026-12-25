package fr.studyhub.assistant;

import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/** Références [S1] placées dans une réponse. Le modèle peut en inventer : seules celles des passages fournis restent. */
final class Citations {

    /** {@code numbers} : passages réellement cités. */
    record Checked(String text, Set<Integer> numbers) {
    }

    // Aussi [S1, S3] et [S1][S3], que les modèles écrivent indifféremment.
    private static final Pattern REFERENCE = Pattern.compile("( *)\\[\\s*S\\d{1,3}(?:\\s*(?:,|;|et)\\s*S?\\d{1,3})*\\s*]");
    private static final Pattern NUMBER = Pattern.compile("\\d+");

    private Citations() {
    }

    static Checked check(String answer, int sourceCount) {
        Set<Integer> cited = new TreeSet<>();
        String text = REFERENCE.matcher(answer).replaceAll(match -> {
            List<Integer> known = NUMBER.matcher(match.group()).results().map(n -> Integer.valueOf(n.group()))
                    .filter(n -> n >= 1 && n <= sourceCount).distinct().toList();
            cited.addAll(known);
            return known.isEmpty() ? ""
                    : match.group(1) + known.stream().map(n -> "[S" + n + "]").collect(Collectors.joining());
        });
        return new Checked(text, cited);
    }

    /** Dans une question suivante, « S1 » désignerait un autre passage. */
    static String strip(String answer) {
        return check(answer, 0).text();
    }
}
