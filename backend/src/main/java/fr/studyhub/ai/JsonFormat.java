package fr.studyhub.ai;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Schémas JSON que la réponse d'un modèle doit suivre. Toutes les propriétés sont obligatoires. */
public final class JsonFormat {

    public static final Map<String, Object> TEXT = Map.of("type", "string");
    public static final Map<String, Object> NUMBER = Map.of("type", "integer");
    public static final Map<String, Object> DECIMAL = Map.of("type", "number");
    public static final Map<String, Object> BOOLEAN = Map.of("type", "boolean");

    private JsonFormat() {
    }

    public static Map<String, Object> oneOf(String... values) {
        return Map.of("type", "string", "enum", List.of(values));
    }

    public static Map<String, Object> array(Map<String, Object> items) {
        return Map.of("type", "array", "items", items);
    }

    /**
     * {@code properties} : nom, schéma, nom, schéma… Le modèle les remplit dans cet ordre : ce qui demande de réfléchir
     * se place avant ce qui en découle.
     */
    public static Map<String, Object> object(Object... properties) {
        Map<String, Object> ordered = new LinkedHashMap<>();
        for (int i = 0; i < properties.length; i += 2) {
            ordered.put((String) properties[i], properties[i + 1]);
        }
        return Map.of("type", "object", "required", List.copyOf(ordered.keySet()), "properties", ordered);
    }
}
