"""
The remediation fiches point to the DEE toolbox the inspector shared (« Boîte à outils pour la
remédiation en lecture et en mathématiques », version révisée de juillet 2019).

Two changes, both on fiches that already cite the toolbox:
  1. every bare « boîte à outils de remédiation de la DEE » gets the pages for the reading skill the fiche
     works on (the guide's framed remediation, whose difficulty the teacher picks, gets the whole reading part);
  2. the framed remediation (5 steps: Partage de l'objectif → … → Évaluation) gets the toolbox's two-group
     organisation: what the groupe de renforcement does while E works with the groupe de besoin (p. 7-14).
The toolbox is in French, so no exercise is copied into a Pulaar, Wolof or Seereer fiche.

    python3 apply-toolbox-6.py <manifest.json> <identities.json> <out_dir>

Runs after apply-langage-5b.py (its output is this script's input).
"""
import collections
import json
import os
import re
import sys

APPROVED_AS_IS = {
    "CP Seereer-S08-J5-s035", "CP Seereer-S12-J5-s033", "CP Wolof-S10-J5-s035", "CP Wolof-S17-J2-s006",
    "CP Wolof-S18-J3-s017", "CP Wolof-S21-J4-s030", "CP Wolof-S22-J2-s011",
}

TOOLBOX_LONG = "Boîte à outils de remédiation de la Direction de l'Enseignement Élémentaire"
TOOLBOX_LOWER = "boîte à outils de remédiation de la Direction de l'Enseignement Élémentaire"
TOOLBOX_TITLE = ("Boîte à outils pour la remédiation en lecture et en mathématiques "
                 "(Direction de l'Enseignement Élémentaire, version révisée de juillet 2019)")
SESSION_PAGES = "organisation de la séance en groupe de besoin et groupe de renforcement, p. 7-14"

# Page numbers as printed in the toolbox: (worked example lessons, exercise bank).
SKILL_PAGES = {
    "familiarisation": ("familiarisation avec le monde de l'écrit", "17-19", "107"),
    "sonores": ("composantes sonores du langage", "20-23", "108-109"),
    "code": ("correspondances graphophonologiques", "24-28", "110-113"),
    "vocabulaire": ("vocabulaire", "29-30", "115-122"),
    "mots": ("identification de mots", "31-34", "113-114"),
    "ecriture": ("graphisme et écriture", "35-38", "123-124"),
    "comprehension": ("compréhension", "39-45", "125-128"),
    "fluidite": ("fluidité", "46-58", "129"),
}
# A step's name says which skill it works on: « Chanson de l'alphabet » → letters, « composantes sonores » → sounds.
SKILL_SIGNALS = [
    ("familiarisation", r"monde de l'écrit"),
    ("sonores", r"composantes sonores"),
    ("code", r"alphabet|lettres"),
    ("mots", r"identification de mots|mots décodables|lire des mots"),
    ("vocabulaire", r"vocabulaire"),
    ("ecriture", r"écriture|graphisme"),
    ("comprehension", r"compréhension"),
    ("fluidite", r"fluidité"),
]
WHOLE_READING = "fiches illustratives par composante de la lecture, p. 17-58 ; banque d'exercices de lecture-écriture, p. 107-129"

# Two fiches whose skill the step names do not give: a writing remediation laid out on the guide's frame, and a
# session whose steps are letter sounds, decodable words, then reading sentences under the finger.
SKILLS_BY_FICHE = {
    "CP Pulaar-S11-J4-s029": ["ecriture"],
    "CI Wolof-S18-J4-s028": ["code", "mots", "fluidite"],
}

FRAME_STEPS = ["partage", "mise en situation", "correction", "entra", "évaluation"]


def step_kind(etape):
    """« Phase 4 : Entraînement/ Renforcement » → "entra"; None for a step outside the guide's frame."""
    name = re.sub(r"^(Phase|Étape)\s*\d+\s*:\s*", "", etape).strip().lower()
    for kind in FRAME_STEPS:
        if name.startswith(kind):
            return kind
    return None


def is_frame(content):
    kinds = [step_kind(phase["etape"]) for phase in content["phases"]]
    return kinds == FRAME_STEPS


def skills_of(content):
    step_names = " ".join(phase["etape"] + " " + phase["activite"] for phase in content["phases"])
    return [skill for skill, signal in SKILL_SIGNALS if re.search(signal, step_names, re.I)]


def pages_sentence(skills):
    """« composantes sonores du langage : fiches illustratives p. 20-23, exercices p. 108-109 ; … »"""
    if not skills:
        return WHOLE_READING
    parts = []
    for skill in skills:
        name, lessons, exercises = SKILL_PAGES[skill]
        parts.append(f"{name} : fiches illustratives p. {lessons}, exercices p. {exercises}")
    return " ; ".join(parts)


def exercise_pages(skills):
    if not skills:
        return "exemples d'exercices p. 107-129"
    pages = ", ".join(SKILL_PAGES[skill][2] for skill in skills)
    return f"exemples d'exercices p. {pages}"


def point_marks(text, skills):
    """The teacher's « [à compléter …, à l'aide de la boîte à outils …] » marks get the pages to open."""
    def mark(line):
        old = f"[à compléter par l'enseignant(e), à l'aide de la {TOOLBOX_LOWER}]"
        if old not in line:
            return line
        # « Détermine le temps et les modalités de travail » is about organising the session, not an exercise.
        pages = "p. 7-14" if re.search(r"temps et les modalités", line) else exercise_pages(skills)
        return line.replace(old, f"[à compléter par l'enseignant(e), à l'aide de la boîte à outils de remédiation de la DEE, {pages}]")
    return mark(text)


# What the teacher does with the groupe de renforcement at each step, from the toolbox's timetable (p. 8-12).
TEACHER_ASIDE = "Auprès du groupe de renforcement : "
PUPILS_ASIDE = "Élèves du groupe de renforcement : "
GROUPS_OPENING = ("Forme le groupe de besoin et le groupe de renforcement (boîte à outils de remédiation de la DEE, p. 7-14). "
                  "L'objectif est partagé avec toute la classe ; ensuite, sauf mention « groupe de renforcement », "
                  "les lignes de cette fiche concernent le groupe de besoin.")
CLASS_REVIEW_DETAIL = ("fait dire les tâches exécutées, les difficultés et les stratégies utilisées ; "
                       "valorise le travail et les progrès ; négocie les activités à venir.")
# « Évalue globalement la séance et négocie les décisions avec le groupe classe. », or the same split over two lines
# (« Évalue globalement la séance. » / « Négocie les décisions avec le groupe classe »).
CLASS_REVIEW_END = re.compile(r"^(.*[Nn]égocie les décisions avec le groupe classe)\.?$")
CLASS_REVIEW_START = re.compile(r"^(Évalue globalement la séance|Négocie les décisions)")
PUPILS_CLASS_REVIEW_START = re.compile(r"^Évaluent globalement la séance")
# « (démarche : voir le guide, semaine 9, jour 4, p. 141) Propose un ou des exercices… » carries a pointer first.
EXERCISE_PROPOSED = re.compile(r"^(\(démarche[^)]*\)\s*)?Propose un (ou des )?exercices?")


def first_index(lines, pattern, default):
    for index, line in enumerate(lines):
        if pattern.search(line):
            return index
    return default


def add_class_review_detail(phase):
    """Spell out the whole-class review the toolbox closes every session with (p. 8)."""
    teacher = phase["enseignant"]
    for index, line in enumerate(teacher):
        found = CLASS_REVIEW_END.match(line)
        if found:
            teacher[index] = f"{found.group(1)} : {CLASS_REVIEW_DETAIL}"
            return
    teacher.append(f"Évalue globalement la séance avec le groupe classe : {CLASS_REVIEW_DETAIL}")


def add_two_groups(content):
    for phase in content["phases"]:
        kind = step_kind(phase["etape"])
        teacher = phase["enseignant"]
        pupils = phase["eleves"]

        if kind == "partage":
            teacher.insert(0, GROUPS_OPENING)
            teacher.append(TEACHER_ASIDE + "donne les consignes d'un travail en autonomie (exercices au tableau, dans l'outil de l'élève ou sur des fiches).")
            pupils.append(PUPILS_ASIDE + "écoutent les consignes du travail en autonomie.")
        elif kind == "mise en situation":
            teacher.append(TEACHER_ASIDE + "contrôle le travail en autonomie et aide au besoin.")
            pupils.append(PUPILS_ASIDE + "travaillent en autonomie.")
        elif kind == "entra":
            # The timetable gives the groupe de renforcement its next exercise right after the groupe de besoin gets
            # its own, before the correction (CI S09 J4 also repeats the class-review line here: stay above it).
            proposed = first_index(teacher, EXERCISE_PROPOSED, None)
            after_exercise = len(teacher) if proposed is None else proposed + 1
            teacher.insert(after_exercise, TEACHER_ASIDE + "propose un autre exercice.")
            pupils.insert(first_index(pupils, PUPILS_CLASS_REVIEW_START, len(pupils)), PUPILS_ASIDE + "font l'exercice proposé.")
        elif kind == "évaluation":
            add_class_review_detail(phase)
            # The final check of the independent work comes BEFORE the whole class meets again (15H55, then 15H57).
            before_review = first_index(teacher, CLASS_REVIEW_START, len(teacher))
            teacher.insert(before_review, TEACHER_ASIDE + "contrôle le travail, puis fait l'évaluation finale du travail en autonomie.")


def apply(key, content):
    skills = SKILLS_BY_FICHE.get(key) or ([] if is_frame(content) else skills_of(content))

    content["contenu"] = content["contenu"].replace(
        f"s'appuie sur la {TOOLBOX_LOWER} pour les types d'exercices et leur mise en œuvre dans la classe.",
        f"s'appuie sur la boîte à outils de remédiation de la DEE (juillet 2019) pour les types d'exercices et leur mise en œuvre "
        f"dans la classe : {SESSION_PAGES} ; {pages_sentence(skills)}.")
    # « étiquettes. ; Boîte à outils … » — the full stop is left over from joining two lists.
    content["materiel"] = content["materiel"].replace(". ; " + TOOLBOX_LONG, " ; " + TOOLBOX_LONG)
    content["materiel"] = content["materiel"].replace(TOOLBOX_LONG, TOOLBOX_TITLE)
    # 22 fiches cite the toolbox only in a « [à compléter …] » mark: the matériel is where its full title belongs.
    if TOOLBOX_TITLE not in content["materiel"]:
        content["materiel"] = content["materiel"].rstrip(" .") + " ; " + TOOLBOX_TITLE + "."
    # « Tableau ; ; Boîte à outils … » — an empty slot left when an earlier pass removed an item.
    content["materiel"] = re.sub(r"(\s*;)+\s*;", " ;", content["materiel"])

    content["materiel"] = point_marks(content["materiel"], skills)
    for phase in content["phases"]:
        phase["enseignant"] = [point_marks(line, skills) for line in phase["enseignant"]]
        phase["eleves"] = [point_marks(line, skills) for line in phase["eleves"]]

    if is_frame(content):
        add_two_groups(content)
    if is_frame(content):
        return "frame" + ("+" + "+".join(skills) if skills else "")
    return "skill:" + "+".join(skills or ["none"])


def main(manifest_path, identities_path, out_dir):
    manifest = json.load(open(manifest_path))
    identities = json.load(open(identities_path))
    report = {}
    out_manifest = []
    for item in manifest:
        key = f"{item['grade']} {item['name']}"
        raw = open(item["fixed"]).read()
        if key in APPROVED_AS_IS or "oîte à outils" not in raw:
            out_manifest.append(item)
            continue
        content = json.loads(raw)
        kind = apply(key, content)
        fixed = item["fixed"]
        if json.dumps(content, ensure_ascii=False) != json.dumps(json.loads(raw), ensure_ascii=False):
            folder = os.path.join(out_dir, item["grade"])
            os.makedirs(folder, exist_ok=True)
            fixed = os.path.join(folder, f"{item['name']}.json")
            json.dump(content, open(fixed, "w"), ensure_ascii=False, indent=1)
            report[key] = kind
        out_manifest.append({**item, "fixed": fixed})

    os.makedirs(out_dir, exist_ok=True)
    json.dump(out_manifest, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    json.dump(identities, open(os.path.join(out_dir, "identities.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(out_dir, "report.json"), "w"), ensure_ascii=False, indent=1)
    print(f"{len(report)} fiches changed:", dict(collections.Counter(report.values())))


if __name__ == "__main__":
    main(*sys.argv[1:4])
