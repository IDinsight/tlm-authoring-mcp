#!/usr/bin/env python3
"""
Four corrections the inspector's second round of reviews asked for (2026-12-23), applied by rule to
every fiche they concern, with no model.

1. Silent reading (review n°17). After the teacher builds a syllable letter by letter (« d » – « o »,
   then « do »), the CP guide has a step the CI guide leaves out: point at each letter in silence,
   « say the sounds in your head », then read the syllable. The same for a word built syllable by
   syllable. The CI fiches get that step, in the CP guide's words, after the Tu fais of each such
   sequence, marked ◊ like any line the guide does not print.
2. The text to read (review n°15). A « Familiarisation avec le monde de l'écrit » séance reads a text
   the guide never names; the fiche printed « [le guide ne précise pas : le texte …] ». It now says the
   teacher chooses it, from the pupil's tool or another class support.
3. Borrowed method (review n°12). « [démarche reprise de la Semaine 2, Jour 1 : le guide ne la redonne
   pas ici] » read as a fault of the fiche. It becomes a plain reference with the guide's page:
   « (démarche : voir le guide, semaine 2, jour 1, p. 36) ».
4. Place in the lesson (reviews n°8 and n°16). A langage lesson runs over two or three séances
   (acquisition, consolidation, exploitation), each its own fiche because a teacher asks for a week and
   a day. Each such fiche now says which séance of the lesson it is and where the others are.

Usage: apply-review-rules.py <manifest.json> <out-dir>
The manifest lists {grade, edition, name, input, fixed}: `fixed` is the fiche's current content. Writes
<out-dir>/<grade>/<name>.json for each fiche a rule changed, <out-dir>/manifest.json (every fiche,
`fixed` pointing at its new content when it changed) and <out-dir>/report.json (what changed where).
"""
import collections
import copy
import json
import os
import re
import sys

# --- 1. Silent reading -------------------------------------------------------------------------

LETTER_PAIR = re.compile(r"«[^»]+»\s*[–-]\s*«")  # « d » – « o »: the teacher builds the unit aloud
SLIDE_UNDER = re.compile(r"^(?:Je fais\s*:\s*)?[Gg]lisse (?:son|le) doigt sous (la syllabe|le mot)")
SPOKEN = re.compile(r"«\s*([^«»]+?)\s*»")
ALREADY_SILENT = re.compile(r"dans (?:ma|ta|sa|notre|votre|leur) tête")
TU_FAIS = re.compile(r"^\s*(?:\()?Tu fais")
NEXT_SEQUENCE = re.compile(r"^\s*(?:\()?Je fais")
GROUP_WORK = re.compile(r"^(?:En groupes|Se mettent en groupes|À tour de rôle|Ouvrent)")


def silent_teacher_lines(unit, example):
    """The CP guide's wording (CP Pulaar, semaine 1, jour 1), for a syllable or a word."""
    if unit == "la syllabe":
        said = f"« {example} »" if example else "la syllabe"
        return [
            "Je fais : ◊ dit « Maintenant, nous allons lire les syllabes. Je vais dire les sons dans ma tête et après, je vais lire la syllabe. »",
            f"Pointe chaque lettre en silence, puis glisse son doigt sous la syllabe et dit {said}.",
            "Fait de même avec chaque syllabe de la rangée.",
            "Nous faisons : dit « Tous ensemble. On va lire les syllabes. Nous allons dire les sons dans notre tête et après, nous allons lire la syllabe. »",
            "Pointe chaque lettre en silence, puis glisse son doigt sous la syllabe ; dit avec les LVs chaque syllabe de la rangée.",
            "Tu fais : dit « [Nom de l'LV], dis les sons dans ta tête puis glisse ton doigt et lis directement les syllabes. » [RX3 LVs]",
        ]
    said = f"« {example} »" if example else "le mot"
    return [
        "Je fais : ◊ dit « Maintenant, nous allons lire des mots. Je vais dire les syllabes dans ma tête puis, je vais lire le mot. »",
        f"Glisse le doigt sous chaque syllabe en silence, puis sous le mot et dit d'un trait {said}.",
        "Fait de même avec chaque mot de la rangée.",
        "Nous faisons : dit « Tous ensemble. Nous allons lire des mots. Nous allons dire les syllabes dans notre tête puis nous allons lire le mot. »",
        "Glisse le doigt sous chaque syllabe en silence, puis dit d'un trait avec les LVs chaque mot de la rangée.",
        "Tu fais : dit « [Nom de l'LV], dis les syllabes dans ta tête puis glisse ton doigt et lis directement les mots. » [RX3 LVs]",
    ]


def silent_pupil_lines(unit):
    if unit == "la syllabe":
        return [
            "◊ Disent avec E les sons dans leur tête, puis lisent chaque syllabe.",
            "Un LV à la fois pointe chaque lettre en silence, puis glisse son doigt sous la syllabe et la lit.",
        ]
    return [
        "◊ Disent avec E les syllabes dans leur tête, puis lisent chaque mot d'un trait.",
        "Un LV à la fois glisse le doigt sous chaque syllabe en silence, puis sous le mot, et le lit d'un trait.",
    ]


def after_tu_fais(lines, start):
    """Where a sequence's Tu fais ends: after its Tu fais line and the lines that carry it out, before
    the next sequence. None when the sequence has no Tu fais."""
    for index in range(start + 1, len(lines)):
        if NEXT_SEQUENCE.match(lines[index]):
            return None
        if TU_FAIS.match(lines[index]):
            end = index + 1
            while end < len(lines) and re.match(r"^(?:Interroge|\[RX|Fait lire|Reprend)", lines[end]):
                end += 1
            return end
    return None


def built_sequences(teacher):
    """Each place the teacher builds a unit aloud then reads it: (line, « la syllabe » or « le mot », the unit)."""
    sequences = []
    for index, text in enumerate(teacher):
        slide = SLIDE_UNDER.match(text)
        if slide and index > 0 and LETTER_PAIR.search(teacher[index - 1]):
            spoken = SPOKEN.findall(text)
            sequences.append((index, slide[1], spoken[-1] if spoken else ""))
    return sequences


def insert_pupil_lines(pupils, units):
    """The pupils' side of each added step, after the « Un LV à la fois … » line of the matching
    sequence, or before the group work when the fiche has no such line."""
    one_at_a_time = [i for i, text in enumerate(pupils) if text.startswith("Un LV")]
    for order, unit in enumerate(units):
        if order < len(one_at_a_time):
            after = one_at_a_time[order] + 1
        else:
            after = next((i for i, text in enumerate(pupils) if GROUP_WORK.match(text)), len(pupils))
        after += 2 * order  # the lines already added above this one
        pupils[after:after] = silent_pupil_lines(unit)


def add_silent_reading(phases):
    """Adds the step to each sequence of a fiche. Where the moments are lines of one step, the step's
    lines follow the sequence's Tu fais; where they are steps of their own (« Étape 2 … — Tu fais »),
    a step « … — lire dans sa tête » follows that Tu fais step. Returns the units added, in order."""
    added = []
    own_step = collections.defaultdict(list)  # step name → units whose Tu fais is a step of its own
    for phase in phases:
        teacher = phase.get("enseignant") or []
        if ALREADY_SILENT.search(" ".join(teacher)):
            continue
        inline = []
        # From the last sequence back, so the positions of the earlier ones stay right.
        for index, unit, example in reversed(built_sequences(teacher)):
            insert_at = after_tu_fais(teacher, index)
            if insert_at is None:
                own_step[step_name(phase)].insert(0, (unit, example))
                continue
            teacher[insert_at:insert_at] = silent_teacher_lines(unit, example)
            inline.insert(0, unit)
        if inline:
            insert_pupil_lines(phase.setdefault("eleves", []), inline)
            added += inline

    for name, units in own_step.items():
        same_step = [i for i, phase in enumerate(phases) if step_name(phase) == name]
        tu_fais = [i for i in same_step if TU_FAIS_STEP.search(phases[i].get("etape") or "")]
        after = (tu_fais or same_step)[-1] + 1
        silent_step = {
            **{key: phases[after - 1].get(key) for key in ("phase", "activite") if key in phases[after - 1]},
            "etape": f"{name} — lire dans sa tête",
            "enseignant": [line for unit, example in units for line in silent_teacher_lines(unit, example)],
            "eleves": [line for unit, _ in units for line in silent_pupil_lines(unit)],
            "modalites": "Collectif, puis individuel",
        }
        phases.insert(after, silent_step)
        added += [unit for unit, _ in units]
    return added


TU_FAIS_STEP = re.compile(r"—\s*Tu fais\s*$")


def step_name(phase):
    """« Étape 2 : Construire … — Tu fais » → « Étape 2 : Construire … »."""
    return re.split(r"\s+—\s+(?:Je fais|Nous faisons|Tu fais)\s*$", phase.get("etape") or "")[0]


# --- 2. The text to read -----------------------------------------------------------------------

FAMILIARISATION = re.compile(r"monde de l.écrit", re.I)
TEXT_UNNAMED = re.compile(r"\s*\[le guide ne précise pas : ([^\]]*(?:texte|histoire|support)[^\]]*)\]")
PAGE_UNNAMED = re.compile(r"\s*\[le guide ne précise pas : ((?:la |quelle |à quelle )page[^\]]*)\]")
TEXT_CHOICE = "L'enseignant(e) choisit un texte (outil de l'élève ou autre support de la classe)."


def name_the_text_choice(content):
    count = 0

    def fix(text):
        nonlocal count
        text, text_marks = TEXT_UNNAMED.subn(" (texte au choix de l'enseignant(e) : outil de l'élève ou autre support de la classe)", text)
        text, page_marks = PAGE_UNNAMED.subn(" (page au choix de l'enseignant(e))", text)
        count += text_marks + page_marks
        return text

    content["contenu"] = fix(content["contenu"])
    for phase in content["phases"]:
        for side in ("enseignant", "eleves"):
            phase[side] = [fix(text) for text in phase.get(side) or []]
    marks_before = count
    content["materiel"] = fix(content["materiel"])
    says_who_chooses = count > marks_before
    if not says_who_chooses and TEXT_CHOICE not in content["materiel"]:
        content["materiel"] = f"{content['materiel'].rstrip()} {TEXT_CHOICE}".strip()
        count += 1
    return count


# --- 3. Borrowed method ------------------------------------------------------------------------

BORROWED_MARK = re.compile(r"\[démarche reprise de la Semaine (\d+), Jour (\d+)(?: \(p\. (\d+)\))?(?: : le guide ne la redonne pas ici)?\]")


def reference_borrowed_method(content, input_, pages_of_day):
    """pages_of_day(week, day) gives the guide page of that day's séance in the same discipline."""
    borrowed_pages = {(b["week"], b["day"]): b["pages"][0] for b in input_.get("borrowed") or [] if b.get("pages")}
    count = 0

    def reference(found):
        nonlocal count
        week, day = int(found[1]), int(found[2])
        page = found[3] or borrowed_pages.get((week, day)) or pages_of_day(week, day)
        count += 1
        where = f"semaine {week}, jour {day}" + (f", p. {page}" if page else "")
        return f"(démarche : voir le guide, {where})"

    def fix(text):
        referenced = BORROWED_MARK.sub(reference, text)
        # « (démarche : …) Je fais : pointe … » would hide the moment behind the reference: the
        # moment leads, the reference follows the line.
        leading = re.match(r"^(\(démarche : [^)]*\))\s+((?:Je fais|Nous faisons|Tu fais)\s*:.*)$", referenced)
        return f"{leading[2]} {leading[1]}" if leading else referenced

    content["contenu"] = fix(content["contenu"])
    for phase in content["phases"]:
        for side in ("enseignant", "eleves", "modalites"):
            value = phase.get(side)
            if isinstance(value, list):
                phase[side] = [fix(text) for text in value]
            elif isinstance(value, str):
                phase[side] = fix(value)
    return count


# --- 4. Place in the langage lesson -----------------------------------------------------------

STAGES = [("acquisition", re.compile(r"Acquisition", re.I)),
          ("consolidation", re.compile(r"Consolidation", re.I)),
          ("exploitation", re.compile(r"Exploitation", re.I))]


def stages_of(input_):
    titles = " ".join(activity["title"] for activity in input_.get("activities") or [])
    return [name for name, pattern in STAGES if pattern.search(titles)]


def seance_key(name):
    week, day, number = map(int, re.search(r"S(\d+)-J(\d+)-s(\d+)", name).groups())
    return week, day, number


def langage_lessons(entries):
    """Group each edition's langage séances into lessons. A lesson opens with an acquisition and holds
    the consolidation and exploitation séances after it, until the next acquisition; a séance the
    guide sends back to an earlier day (« sur le contenu de la Semaine 16 Jour 1 ») joins the lesson
    whose acquisition is on that day instead."""
    by_stream = collections.defaultdict(list)
    for entry in entries:
        if re.match(r"Langage", entry["input"]["discipline"]) and entry["stages"]:
            by_stream[(entry["grade"], entry["edition"], entry["input"]["discipline"])].append(entry)

    lessons = []
    for stream in by_stream.values():
        stream.sort(key=lambda entry: seance_key(entry["name"]))
        acquisition_on_day = {}
        for entry in stream:
            week, day, _ = seance_key(entry["name"])
            if "acquisition" in entry["stages"]:
                acquisition_on_day.setdefault((week, day), entry["key"])

        members = collections.defaultdict(list)
        anchor = None
        for entry in stream:
            if "acquisition" in entry["stages"]:
                anchor = entry["key"]
            referenced = [(ref["week"], ref["day"]) for ref in entry["input"].get("referenced") or []]
            pointed = next((acquisition_on_day[day] for day in referenced if day in acquisition_on_day), None)
            if "acquisition" not in entry["stages"] and pointed:
                members[pointed].append(entry)
            elif anchor:
                members[anchor].append(entry)
        lessons += [lesson for lesson in members.values() if len(lesson) > 1]
    return lessons


def describe(entry):
    week, day, number = seance_key(entry["name"])
    return f"semaine {week}, jour {day} (fiche s{number:03d})", " et ".join(entry["stages"])


def place_lines(lesson):
    lines = {}
    for position, entry in enumerate(lesson, start=1):
        others = []
        for other_position, other in enumerate(lesson, start=1):
            if other is entry:
                continue
            where, stages = describe(other)
            others.append(f"séance {other_position} ({stages}) : {where}")
        _, stages = describe(entry)
        lines[entry["key"]] = f"Séance {position} sur {len(lesson)} de la leçon ({stages}). " + " ; ".join(others).capitalize() + "."
    return lines


# --- Driver -----------------------------------------------------------------------------------

def main(manifest_path, out_dir):
    manifest = json.load(open(manifest_path))
    entries = []
    for item in manifest:
        input_ = json.load(open(item["input"]))
        entries.append({**item, "key": f"{item['grade']} {item['name']}", "input": input_, "input_path": item["input"],
                        "content": json.load(open(item["fixed"])), "stages": stages_of(input_)})

    # The guide page of a day's séance, in the same discipline when there is one, else the day's first.
    first_page = {}
    for entry in sorted(entries, key=lambda entry: seance_key(entry["name"])):
        header = entry["input"]["header"]
        if header.get("pages"):
            day = (entry["grade"], entry["edition"], header["week"], header["day"])
            first_page.setdefault(day + (entry["input"]["discipline"],), header["pages"][0])
            first_page.setdefault(day, header["pages"][0])

    places = {}
    for lesson in langage_lessons(entries):
        places.update(place_lines(lesson))

    report = collections.defaultdict(dict)
    out_manifest = []
    for entry in entries:
        original = copy.deepcopy(entry["content"])
        content = entry["content"]
        changes = report[entry["key"]]

        if entry["grade"] == "CI":
            added = add_silent_reading(content["phases"])
            if added:
                changes["silentReading"] = added
        if FAMILIARISATION.search(entry["input"]["title"]):
            changes["textChoice"] = name_the_text_choice(content)

        discipline = entry["input"]["discipline"]
        day_of = lambda week, day: (entry["grade"], entry["edition"], week, day)
        pages = lambda week, day: first_page.get(day_of(week, day) + (discipline,)) or first_page.get(day_of(week, day))
        referenced = reference_borrowed_method(content, entry["input"], pages)
        if referenced:
            changes["borrowedReference"] = referenced
        if entry["key"] in places:
            content["place"] = places[entry["key"]]
            changes["place"] = content["place"]

        fixed = entry["fixed"]
        if content != original:
            folder = os.path.join(out_dir, entry["grade"])
            os.makedirs(folder, exist_ok=True)
            fixed = os.path.join(folder, f"{entry['name']}.json")
            json.dump(content, open(fixed, "w"), ensure_ascii=False, indent=1)
        else:
            report.pop(entry["key"], None)
        out_manifest.append({key: entry[key] for key in ("grade", "edition", "name")} | {"input": entry["input_path"], "fixed": fixed})

    json.dump(out_manifest, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(out_dir, "report.json"), "w"), ensure_ascii=False, indent=1)
    totals = collections.Counter(rule for changes in report.values() for rule in changes)
    print(f"{len(report)} fiches changed:", dict(totals))


if __name__ == "__main__":
    main(*sys.argv[1:3])
