#!/usr/bin/env python3
"""Vérifie les skills de StudyHub.

  python3 tools/verify-skills/verify.py            structure, liens et extraction du code
  python3 tools/verify-skills/verify.py --run      + compilation et tests (Java 21, Maven, Node 22.22+, Docker)

Les blocs de code dont la première ligne est « fichier: chemin » sont extraits dans build/.
Ce dossier est un banc d'essai des exemples, pas l'application StudyHub.
"""
import re
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SKILLS = HERE.parents[1] / ".claude" / "skills"
BUILD = HERE / "build"
OWN = ["springboot-architect", "react-typescript-expert", "local-ai-engineering",
       "rag-document-engineering", "interactive-learning-design", "quality-assurance"]
BLOCK = re.compile(r"^```(\w+)\n(?://|--|#|/\*) fichier: (\S+?)(?: \*/)?\n(.*?)^```", re.M | re.S)
errors = []


def check(condition, message):
    if not condition:
        errors.append(message)


def structure():
    for name in OWN:
        text = (SKILLS / name / "SKILL.md").read_text(encoding="utf-8")
        header = re.match(r"---\nname: (\S+)\ndescription: (.+)\n---\n", text)
        check(header, f"{name}: en-tête YAML invalide")
        if not header:
            continue
        check(header[1] == name, f"{name}: le nom ne correspond pas au dossier")
        check(len(header[2]) <= 1024, f"{name}: description de {len(header[2])} caractères (max 1024)")
        check(": " not in header[2] and "<" not in header[2], f"{name}: caractère dangereux dans la description YAML")
        check(len(text.splitlines()) < 500, f"{name}: SKILL.md trop long")
        for heading in ("## Frontières", "## Bonnes et mauvaises pratiques", "## Critères vérifiables"):
            check(heading in text, f"{name}: section absente : {heading}")
        check(text.count("- [ ]") >= 5, f"{name}: trop peu de critères")
        check("https://" in text, f"{name}: aucune documentation officielle")
        cited = set(re.findall(r"`(references/[\w-]+\.md)`", text))
        present = {f"references/{p.name}" for p in (SKILLS / name / "references").glob("*.md")}
        check(cited == present, f"{name}: références citées et présentes différentes : {cited ^ present}")
    for path in (p for n in OWN for p in (SKILLS / n).rglob("*.md")):
        text = path.read_text(encoding="utf-8")
        check(text.count("```") % 2 == 0, f"{path.name}: bloc de code non fermé")
        for other in re.findall(r"`([a-z]+(?:-[a-z]+)+)/references/([\w-]+\.md)`", text):
            check((SKILLS / other[0] / "references" / other[1]).exists(), f"{path.name}: lien mort {other}")


def extract():
    if BUILD.exists():
        # node_modules et target sont conservés pour accélérer les relances
        for part in ("backend/src", "frontend/src"):
            shutil.rmtree(BUILD / part, ignore_errors=True)
    for part in ("backend", "frontend"):
        shutil.copytree(HERE / part, BUILD / part, dirs_exist_ok=True)
    seen = {}
    for name in OWN:
        for path in sorted((SKILLS / name).rglob("*.md")):
            for _, target, code in BLOCK.findall(path.read_text(encoding="utf-8")):
                check(target not in seen, f"{target} défini dans {seen.get(target)} et {path.name}")
                check(".." not in target and target.startswith(("backend/", "frontend/")), f"chemin refusé : {target}")
                seen[target] = path.name
                output = BUILD / target
                output.parent.mkdir(parents=True, exist_ok=True)
                output.write_text(code, encoding="utf-8")
    return len(seen)


def run(label, folder, *commands):
    for command in commands:
        done = subprocess.run(command, cwd=BUILD / folder, shell=True, text=True, capture_output=True)
        output = done.stdout + done.stderr
        if done.returncode:
            return f"ÉCHEC {label} : {command}\n" + "\n".join(output.splitlines()[-80:])
    summary = re.findall(r"^.*(?:Tests run: \d+, .*|Tests +\d+ .*)$", output if label == "frontend" else output, re.M)
    return f"OK {label} : {summary[-1].strip() if summary else ''}"


structure()
count = extract()
print(f"{len(OWN)} skills contrôlés, {count} fichiers extraits")
if errors:
    sys.exit("\n".join(errors))
if "--run" in sys.argv:
    with ThreadPoolExecutor() as pool:
        jobs = [pool.submit(run, "backend", "backend", "mvn -B verify"),
                pool.submit(run, "frontend", "frontend",
                            "npm install --no-audit --no-fund", "npm run typecheck", "npm run lint",
                            "npm run build", "npm test")]
        results = [job.result() for job in jobs]
    print("\n".join(results))
    sys.exit(any(r.startswith("ÉCHEC") for r in results))
