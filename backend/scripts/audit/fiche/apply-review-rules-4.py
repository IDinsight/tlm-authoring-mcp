#!/usr/bin/env python3
"""
Corrections from the inspector's fourth round of reviews (n°31–40, CP Pulaar, 2026-12-25), no model.

Rules applied to every fiche they concern:
  A. Remediation (n°31). The teacher states the difficulty and the goal; exercises, supports and
     modalities come from the DEE remediation toolbox.
  B. Situations and questions (n°38, 39). Where the guide gives no situation or question, the teacher
     chooses one: the note becomes « [à compléter par l'enseignant(e) : au choix …] ».
  C. Moments (n°33, 34). A step that runs Je fais → Nous faisons → Tu fais without saying so is split
     into one row per moment; a step done by the pupils alone (« Individuel (Tu fais) ») says TU FAIS.
  D. Words to explain (n°37): those that may hinder understanding of the text, chosen by the teacher.
One-off corrections on the fiches reviewed: n°32, 35, 36, 37, 38.

Usage: apply-review-rules-4.py <manifest.json> <identities.json> <out-dir>
Writes <out-dir>/<grade>/<name>.json for each fiche changed, <out-dir>/manifest.json (every fiche),
<out-dir>/changed-manifest.json (only those changed), <out-dir>/identities.json and report.json.
"""
import collections
import copy
import json
import os
import re
import sys


def tolerant(pattern):
    """Let « : » and « » written with plain spaces match the fiches' non-breaking spaces."""
    return pattern.replace(" : ", r"\s*:\s*").replace("« ", r"«\s*").replace(" »", r"\s*»")


def map_strings(value, fix):
    """Apply fix to every string inside a fiche's content."""
    if isinstance(value, str):
        return fix(value)
    if isinstance(value, list):
        return [map_strings(item, fix) for item in value]
    if isinstance(value, dict):
        return {key: map_strings(item, fix) for key, item in value.items()}
    return value


CHOICE = " [à compléter par l'enseignant(e) : au choix, selon le niveau de la classe et les réalités locales]"
REMEDIATION_CHOICE = " [à compléter par l'enseignant(e), selon les difficultés repérées chez les élèves]"
# Spelled out: « DEE » alone is coloured as a Wolof word (« dee ») by the fiche's language colours.
TOOLBOX = (
    " [à compléter par l'enseignant(e), à l'aide de la boîte à outils de remédiation"
    " de la Direction de l'Enseignement Élémentaire]"
)
WHICH = r"(?:lequel|lesquels|lesquelles|laquelle)"


# --- A. Remediation --------------------------------------------------------------------------

# Round 3 rewrote every remediation fiche's OA to this opening, so it identifies them.
REMEDIATION_OA = "L'enseignant(e) situe les difficultés des élèves"
DIFFICULTY_NOTE = re.compile(r"\s*\[le guide ne précise pas\s*:\s*la difficulté diagnostiquée[^\]]*\]")
TOOL_NOTE = re.compile(
    r"\s*\[le guide ne précise pas\s*:?\s*(?:" + WHICH + r"|les exercices|l'exercice|sur quel support|quel outil)\]"
)
# « Propose un exercice approprié [lequel] », « supports des exercices [lesquels] », « Détermine le
# temps et les modalités de travail [lesquels] » — not « Lit les lettres [lesquelles] ».
ABOUT_TOOLS = re.compile(r"exercice|support|modalit|outil", re.I)


# Round 3 left « Propose un ou des exercices … [à compléter …, selon les difficultés …] »; n°31 puts the
# exercises in the toolbox's hands.
EXERCISES_BY_TEACHER = re.compile(r"(exercices?[^\[]*)" + re.escape(REMEDIATION_CHOICE))


def fix_remediation_text(text):
    text = DIFFICULTY_NOTE.sub(REMEDIATION_CHOICE, text)
    text = EXERCISES_BY_TEACHER.sub(lambda match: match.group(1).rstrip() + TOOLBOX, text)

    def replace(match):
        before = text[: match.start()][-100:]
        return TOOLBOX if ABOUT_TOOLS.search(before) else match.group(0)

    return TOOL_NOTE.sub(replace, text)


# --- B. Situations and questions -------------------------------------------------------------

SITUATION_NOTE = re.compile(
    r"\s*\[le guide ne précise pas\s*:?\s*(?:les |la |quelles |les autres |d'autres )?"
    r"(?:situations?|mise en situation|questions?(?: à poser)?|situations agies|situations à agir)\]",
    re.I,
)
WHICH_NOTE = re.compile(r"\s*\[le guide ne précise pas\s*:?\s*" + WHICH + r"\]")
ABOUT_SITUATION = re.compile(r"situation|question", re.I)
ABOUT_THINGS = re.compile(r"image|objet|\bmots?\b", re.I)  # round 3's rule, already applied


def situations_by_teacher(text):
    text = SITUATION_NOTE.sub(CHOICE, text)

    def replace(match):
        before = text[: match.start()][-90:].lower()
        if ABOUT_SITUATION.search(before) and not ABOUT_THINGS.search(before[-40:]):
            return CHOICE
        return match.group(0)

    return WHICH_NOTE.sub(replace, text)


# --- C. Moments ------------------------------------------------------------------------------

HAS_MOMENT = re.compile(r"\b(?:je fais|nous faisons|tu fais)\b", re.I)
# The guide's own markers, as printed: « Nous faisons : Tous ensemble », « Tu fais : [Nom de l'LV] ».
TEACHER_TOGETHER = re.compile(r"Tous ensemble|avec les (?:élèves|LVs)|Lisons|Jouons ensemble", re.I)
TEACHER_ALONE = re.compile(
    r"\[Nom de l|Nom de l'LV\]|Mettez-vous en groupes|À tour de rôle|Qui peut|"
    r"Dit\s*:\s*«[^»]*\b(?:pointez|lisez|touchez|posez|écrivez|copiez|montrez)\b|"
    # « Fait lire s en script [RX3 LVs] », « Fait écrire s sur l'ardoise »: the pupils do it.
    r"^(?:◊\s*)?Fait (?:lire|relire|écrire|chanter|répéter|dire|apprécier|passer|pointer|de même avec)\b|"
    r"^(?:◊\s*)?(?:Vérifie que chaque LV|Demande au LV)|"
    r"petits groupes|concours|donnés par les LVs|Demande aux LVs de",
    re.I,
)
# Lines that only carry the moment on: « Répète avec 3 LVs », « Circule et corrige ».
CARRIES_ON = re.compile(
    r"^(?:◊\s*)?(?:NB\s*:\s*)?(?:En cas d'erreur|Répète|Reprend avec|Circule|Laisse|Si un LV|Si des LVs|Demande ensuite|"
    r"Note (?:ceux|les)|Aide|Félicite|Corrige|Attire l.attention|Demande\s*:\s*« Qu'est-ce qu'on vient|Dit\s*:\s*« À côté)"
)
PUPILS_ALONE = re.compile(r"^(?:Un LV|Une? élève|L'élève désigné|En groupes|Chaque|Individuellement)|à tour de rôle", re.I)
PUPILS_TOGETHER = re.compile(r"\bavec E\b|ensemble|en chœur|avec l'enseignant", re.I)
PUPILS_WATCH = re.compile(r"^(?:◊\s*)?(?:Regardent|Écoutent|Observent|Suivent)")

JE, NOUS, TU = "Je fais", "Nous faisons", "Tu fais"


def teacher_moments(lines):
    """Label each teacher line. A demonstration after a Tu fais starts the next Je fais."""
    moment, labels = JE, []
    for line in lines:
        if TEACHER_ALONE.search(line):
            moment = TU
        elif TEACHER_TOGETHER.search(line):
            moment = NOUS
        elif CARRIES_ON.match(line):
            pass
        elif moment == TU:
            moment = JE
        labels.append(moment)
    return labels


def segments_of(lines, labels):
    """[(moment, [lines…]), …], one per run of the same moment."""
    runs = []
    for line, label in zip(lines, labels):
        if runs and runs[-1][0] == label:
            runs[-1][1].append(line)
        else:
            runs.append((label, [line]))
    return runs


def place_pupils(pupil_lines, runs):
    """Put each pupil line beside the teacher run it answers, moving forward only."""
    placed = [[] for _ in runs]
    at = 0
    for line in pupil_lines:
        if PUPILS_ALONE.search(line):
            wanted = TU
        elif PUPILS_TOGETHER.search(line):
            wanted = NOUS
        elif PUPILS_WATCH.match(line):
            wanted = JE
        else:
            wanted = runs[at][0]
        if runs[at][0] != wanted:
            later = [index for index in range(at + 1, len(runs)) if runs[index][0] == wanted]
            if later:
                at = later[0]
        placed[at].append(line)
    return placed


# « Collectif, puis individuel (un LV à la fois), puis petits groupes (2 ou 3) » → its parts.
# A comma inside brackets (« Collectif (Je fais, Nous faisons) ») does not split.
MODALITY_PARTS = re.compile(r",?\s+puis\s+|\s*;\s*|\s+/\s+|,\s*(?![^()]*\))")
TOGETHER_PART = re.compile(r"collectif|classe|ensemble|chœur", re.I)
ALONE_PART = re.compile(r"individuel|groupe|binôme|PLM|ardoise|\bLVs?\b|élève", re.I)


def modality_for(moment, lines, original):
    """Keep the step's own wording for this moment (« individuel (un LV à la fois) »), else a plain one."""
    parts = [part.strip() for part in MODALITY_PARTS.split(original or "") if part.strip()]
    if moment == TU:
        in_groups = any("groupes" in line for line in lines)
        alone = [part for part in parts if ALONE_PART.search(part) and not TOGETHER_PART.match(part)]
        grouped = [part for part in alone if "groupe" in part.lower()]
        single = [part for part in alone if "groupe" not in part.lower()]
        # A Tu fais that names one pupil and then sends the class into groups keeps both parts.
        chosen = (single + grouped) if in_groups else (single or grouped)
        fallback = "Petits groupes (2 ou 3)" if in_groups else "Individuel"
    else:
        chosen = [part for part in parts if TOGETHER_PART.search(part)][:1]
        fallback = "Collectif"
    if not chosen:
        return fallback
    joined = ", puis ".join(chosen)
    return joined[0].upper() + joined[1:]


def split_into_moments(phase):
    """One step with Je fais / Nous faisons / Tu fais folded together → one row per moment."""
    teacher = phase.get("enseignant", [])
    labels = teacher_moments(teacher)
    runs = segments_of(teacher, labels)
    if len(runs) < 2:
        return [phase]
    pupils = place_pupils(phase.get("eleves", []), runs)
    rows = []
    for index, ((moment, lines), pupil_lines) in enumerate(zip(runs, pupils)):
        rows.append({
            **phase,
            "etape": f"{phase['etape']} — {moment}",
            "minutes": phase.get("minutes") if index == 0 else None,
            "enseignant": lines,
            "eleves": pupil_lines,
            "modalites": modality_for(moment, lines + pupil_lines, phase.get("modalites")),
        })
    return rows


def step_has_moments(phase):
    return HAS_MOMENT.search(phase.get("etape", "")) or any(
        HAS_MOMENT.search(line[:20]) for line in phase.get("enseignant", [])
    )


# Only steps that carry the guide's own two markers are the explicit approach; a comprehension step
# that « Demande aux LVs de … » is not, and is left as it is.
GUIDE_TOGETHER = re.compile(r"Tous ensemble", re.I)
GUIDE_ALONE = re.compile(r"\[Nom de l|Nom de l'LV\]|Mettez-vous en groupes", re.I)


def fix_moments(content):
    rows = []
    for phase in content.get("phases", []):
        teacher = phase.get("enseignant", [])
        names_a_pupil = any(GUIDE_ALONE.search(line) for line in teacher)
        if step_has_moments(phase) or not names_a_pupil:
            rows.append(phase)
        elif any(GUIDE_TOGETHER.search(line) for line in teacher):
            rows.extend(split_into_moments(phase))
        elif re.match(r"Individuel", phase.get("modalites") or ""):
            # A weekly revision: every line is the pupils reading alone (n°34).
            rows.append({**phase, "etape": f"{phase['etape']} — {TU}"})
        else:
            rows.append(phase)
    return {**content, "phases": rows}


# --- D. Words to explain ---------------------------------------------------------------------

MEANING_LINE = re.compile(r"(sens de (?:certains )?mots[^\[]*)" + re.escape(CHOICE))
WORDS_THAT_HINDER = " [à compléter par l'enseignant(e) : les mots qui peuvent gêner la compréhension du texte]"


def words_that_hinder(text):
    return MEANING_LINE.sub(lambda match: match.group(1).rstrip() + WORDS_THAT_HINDER, text)


# --- One-off corrections ---------------------------------------------------------------------

def fix_n32(content):
    """Pulaar S04 J4: « Gabi » and « rôti » are in the row the fiche gives."""
    return map_strings(content, lambda text: re.sub(tolerant(r"\s*\[à vérifier : rangées du bloc ■[^\]]*\]"), "", text))


def fix_board(text):
    """n°35: the table is presented on the board (Pulaar S17 J5 and the same lesson in Seereer)."""
    text = re.sub(tolerant(r"\s*\[le guide ne précise pas : où il est présenté(?: aux élèves)?\]"), ", présenté au tableau", text)
    return re.sub(tolerant(r"\s*\[le guide ne précise pas : où le présenter\]"), " au tableau", text)


def fix_n36(content):
    """Pulaar S19 J4: the guide prints « Amadou doit voyager »."""
    def fix(text):
        text = re.sub(tolerant(r"\s*\[à vérifier : le guide imprime « Amadou partir en voyage »[^\]]*\]"), "", text)
        return text.replace("Amadou partir en voyage", "Amadou doit voyager")
    return map_strings(content, fix)


def fix_n37(content):
    """Pulaar S21 J1: « Montre des mots du texte » goes, with the pupils' answer to it."""
    for phase in content["phases"]:
        phase["enseignant"] = [line for line in phase["enseignant"] if not line.startswith("Montre des mots du texte")]
        phase["eleves"] = [line for line in phase["eleves"] if line != "Donnent le sens des mots que E montre dans le texte."]
    return content


def fix_n38(content):
    """Pulaar S22 J3: « Lawƴude » is right."""
    return map_strings(content, lambda text: re.sub(tolerant(r"\s*\[à vérifier : le texte extrait du guide imprime « Lawyude »[^\]]*\]"), "", text))


ONE_OFF = {
    "CP Pulaar-S04-J4-s024": fix_n32,
    "CP Pulaar-S19-J4-s026": fix_n36,
    "CP Pulaar-S21-J1-s002": fix_n37,
    "CP Pulaar-S22-J3-s020": fix_n38,
}


def changed_by(fix, content):
    # Some fixes edit in place; compare against a copy taken first.
    after = fix(copy.deepcopy(content))
    return after, json.dumps(after, ensure_ascii=False) != json.dumps(content, ensure_ascii=False)


def apply_rules(key, content, identity):
    """Returns the fiche's new content and the names of the rules that changed it."""
    rules = []
    steps = [
        ("oneOff", ONE_OFF.get(key)),
        ("remediation", (lambda c: map_strings(c, fix_remediation_text)) if identity.get("oa", "").startswith(REMEDIATION_OA) else None),
        ("situations", lambda c: map_strings(c, situations_by_teacher)),
        ("board", lambda c: map_strings(c, fix_board)),
        ("wordsToExplain", lambda c: map_strings(c, words_that_hinder)),
        ("moments", fix_moments),
    ]
    for name, fix in steps:
        if fix is None:
            continue
        content, changed = changed_by(fix, content)
        if changed:
            rules.append(name)
    return content, rules


def main(manifest_path, identities_path, out_dir):
    manifest = json.load(open(manifest_path))
    identities = json.load(open(identities_path))
    new_manifest, changed_manifest, report = [], [], {}

    for entry in manifest:
        key = f"{entry['grade']} {entry['name']}"
        content = json.load(open(entry["fixed"]))
        content, rules = apply_rules(key, content, identities[key])
        if not rules:
            new_manifest.append(entry)
            continue
        target = os.path.join(out_dir, entry["grade"], entry["name"] + ".json")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        json.dump(content, open(target, "w"), ensure_ascii=False, indent=1)
        moved = {**entry, "fixed": os.path.abspath(target)}
        new_manifest.append(moved)
        changed_manifest.append(moved)
        report[key] = rules

    json.dump(new_manifest, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    json.dump(changed_manifest, open(os.path.join(out_dir, "changed-manifest.json"), "w"), ensure_ascii=False)
    # Identities are unchanged this round; copied so the next render reads one folder.
    json.dump(identities, open(os.path.join(out_dir, "identities.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(out_dir, "report.json"), "w"), ensure_ascii=False, indent=1)
    tally = collections.Counter((key.split()[0], rule) for key, rules in report.items() for rule in rules)
    print(len(changed_manifest), "fiches changed;", sorted(tally.items()))


if __name__ == "__main__":
    main(*sys.argv[1:4])
