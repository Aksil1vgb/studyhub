# Contrat des visuels

Un visuel est une configuration JSON (`visual.config`), validée deux fois : côté Java à la création, côté front à l'affichage. Le serveur fait autorité.

Règles communes : `kind` discrimine le type, `version` permet d'évoluer, `question` est obligatoire, et toute liste est bornée.

## Exemple complet : l'automate

```json
{
  "kind": "automaton",
  "version": 1,
  "question": "Quels mots finissant par ab sont acceptés ?",
  "alphabet": ["a", "b"],
  "states": [
    { "id": "q0", "label": "q0", "accepting": false },
    { "id": "q1", "label": "q1", "accepting": false },
    { "id": "q2", "label": "q2", "accepting": true }
  ],
  "initial": "q0",
  "transitions": [
    { "from": "q0", "symbol": "a", "to": "q1" },
    { "from": "q0", "symbol": "b", "to": "q0" },
    { "from": "q1", "symbol": "a", "to": "q1" },
    { "from": "q1", "symbol": "b", "to": "q2" },
    { "from": "q2", "symbol": "a", "to": "q1" },
    { "from": "q2", "symbol": "b", "to": "q0" }
  ]
}
```

## Validation côté front

```ts
// fichier: frontend/src/visuals/automaton/schema.ts
import { z } from 'zod'

const id = z.string().regex(/^[\w-]{1,30}$/)

export const automatonSchema = z
  .object({
    kind: z.literal('automaton'),
    version: z.literal(1),
    question: z.string().min(1).max(300),
    alphabet: z.array(z.string().length(1)).min(1).max(20),
    states: z
      .array(z.object({ id, label: z.string().min(1).max(40), accepting: z.boolean() }))
      .min(1)
      .max(30),
    initial: id,
    transitions: z.array(z.object({ from: id, symbol: z.string().length(1), to: id })).max(300),
  })
  .superRefine((automaton, context) => {
    const report = (message: string) => context.addIssue({ code: 'custom', message })
    const states = new Set(automaton.states.map((state) => state.id))
    if (states.size !== automaton.states.length) report('Deux états ont le même identifiant')
    if (!states.has(automaton.initial)) report("L'état initial n'existe pas")
    const seen = new Set<string>()
    for (const { from, symbol, to } of automaton.transitions) {
      if (!states.has(from) || !states.has(to)) report(`Transition vers un état inconnu : ${from} → ${to}`)
      if (!automaton.alphabet.includes(symbol)) report(`Symbole hors alphabet : ${symbol}`)
      const key = JSON.stringify([from, symbol])
      if (seen.has(key)) report(`Automate non déterministe : deux transitions ${from} sur ${symbol}`)
      seen.add(key)
    }
  })

export type Automaton = z.infer<typeof automatonSchema>
```

Un AFN aura son propre `kind` et son propre moteur, qui suit un **ensemble** d'états. Relâcher ce schéma rendrait le moteur ci-dessous faux sans erreur visible.

## Moteur

```ts
// fichier: frontend/src/visuals/automaton/run.ts
import type { Automaton } from './schema'

export type Step = {
  state: string | null
  read: string
  remaining: string
  explanation: string
}

export type Run = { steps: Step[]; accepted: boolean }

/** Fonction pure : même automate et même mot, mêmes étapes. L'interface ne fait qu'avancer dans la liste. */
export function runAutomaton(automaton: Automaton, word: string): Run {
  const next = new Map(automaton.transitions.map((t) => [JSON.stringify([t.from, t.symbol]), t.to]))
  const symbols = [...word]
  let state: string | null = automaton.initial
  const steps: Step[] = [
    { state, read: '', remaining: word, explanation: `Départ dans l'état ${state}.` },
  ]
  for (const [index, symbol] of symbols.entries()) {
    const target: string | null = next.get(JSON.stringify([state, symbol])) ?? null
    steps.push({
      state: target,
      read: symbols.slice(0, index + 1).join(''),
      remaining: symbols.slice(index + 1).join(''),
      explanation: target
        ? `Lecture de ${symbol} : ${state} → ${target}.`
        : `Aucune transition depuis ${state} sur ${symbol} : le mot est rejeté.`,
    })
    state = target
    if (state === null) break
  }
  const accepted = automaton.states.some((candidate) => candidate.id === state && candidate.accepting)
  return { steps, accepted }
}
```

`explanation` sert à la fois à l'affichage et aux lecteurs d'écran.

## Validation côté serveur

```java
// fichier: backend/src/main/java/fr/studyhub/visual/AutomatonConfig.java
package fr.studyhub.visual;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Les annotations contrôlent la forme, semanticErrors() contrôle le sens. Les deux sont nécessaires. */
public record AutomatonConfig(
        @NotBlank @Size(max = 300) String question,
        @NotNull @Size(min = 1, max = 20) List<@NotNull @Size(min = 1, max = 1) String> alphabet,
        @NotNull @Size(min = 1, max = 30) List<@NotNull @Valid State> states,
        @NotNull String initial,
        @NotNull @Size(max = 300) List<@NotNull @Valid Transition> transitions) {

    public record State(@NotNull @Pattern(regexp = "[\\w-]{1,30}") String id,
                        @NotBlank @Size(max = 40) String label, boolean accepting) {}

    public record Transition(@NotNull String from, @NotNull @Size(min = 1, max = 1) String symbol,
                             @NotNull String to) {}

    /** À appeler après la validation de forme. */
    public List<String> semanticErrors() {
        var errors = new ArrayList<String>();
        var ids = new HashSet<String>();
        for (var state : states) {
            if (!ids.add(state.id())) {
                errors.add("État en double : " + state.id());
            }
        }
        if (!ids.contains(initial)) {
            errors.add("État initial inconnu : " + initial);
        }
        var seen = new HashSet<List<String>>();
        for (var transition : transitions) {
            if (!ids.contains(transition.from()) || !ids.contains(transition.to())) {
                errors.add("Transition vers un état inconnu : " + transition);
            }
            if (!alphabet.contains(transition.symbol())) {
                errors.add("Symbole hors alphabet : " + transition.symbol());
            }
            if (!seen.add(List.of(transition.from(), transition.symbol()))) {
                errors.add("Automate non déterministe : " + transition);
            }
        }
        return errors;
    }
}
```

Le record sert aussi de type à `ModelGateway.generate()`. En cas d'erreur, une seule régénération avec la liste des erreurs, puis abandon : « pas de visuel » vaut mieux qu'un visuel faux.

Un automate valide peut encore ne pas correspondre au cours. L'utilisateur peut donc corriger ou rejeter tout visuel généré, étiqueté `AI`.

## Autres moteurs

| `kind` | Contrôles de sens indispensables |
|---|---|
| `graph` | arêtes entre sommets existants ; poids ≥ 0 pour Dijkstra |
| `scheduling` | durées > 0, arrivées ≥ 0, quantum > 0 pour Round Robin ; règle d'égalité écrite |
| `function-plot` | expression lue par un analyseur à liste blanche, jamais `eval` ; bornes finies |
| `sequence` | ordre explicite, au moins deux étapes |
| `concept-map` | chaque lien porte un verbe ; pas de nœud isolé |

Quand plusieurs conventions existent (ordre d'arrivée dans Round Robin, par exemple), suis celle du cours et affiche-la.
