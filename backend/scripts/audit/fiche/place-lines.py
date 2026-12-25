"""
Which langage séances make one lesson, read off what the guide says each one works on.

Round 2 grouped a lesson as « an acquisition and every langage séance after it until the next one ».
That breaks in three ways the inspector's n°7/n°8/n°16 and the audit found:
  - a lesson opener filed under another subject (CI Pulaar S20 J3 s016 is « Lecture L1 ») is skipped, so
    the day's exploitation (s018, « en se référant au contenu ci-dessus ») joins week 20 day 1's lesson;
  - an exploitation day with no opener of its own joins the PREVIOUS lesson, a different dialogue;
  - the 13 n°8 séances whose « Semaine N » was misread chain into week 16's lesson.
Here a séance joins only the lesson the guide points it to:
  - the n°8 séances: their own week (the page the guide gives is the week's own);
  - « contenu de la Semaine X Jour Y »: the lesson opened on that day;
  - « ci-dessus », or nothing: the lesson opened earlier the same day;
  - none of those: it stands alone, and prints no place line.
"""
import collections
import json
import re
import sys

STAGES = [("acquisition", re.compile(r"Acquisition", re.I)),
          ("consolidation", re.compile(r"Consolidation", re.I)),
          ("exploitation", re.compile(r"Exploitation", re.I))]
OPENS_A_LESSON = re.compile(r"Situation de communication|^Dialogue|\nDialogue", re.I)
N8_MISREAD = {
    "CI Pulaar-S17-J1-s004", "CI Pulaar-S17-J2-s010", "CI Pulaar-S17-J4-s025", "CI Pulaar-S18-J1-s004",
    "CI Pulaar-S18-J2-s010", "CI Pulaar-S18-J4-s025", "CI Pulaar-S21-J2-s010", "CI Pulaar-S21-J4-s025",
    "CI Seereer-S18-J1-s004", "CI Wolof-S17-J4-s026", "CI Wolof-S18-J1-s003", "CI Wolof-S18-J2-s012",
    "CI Wolof-S18-J4-s025",
}


def seance_key(name):
    return tuple(map(int, re.search(r"S(\d+)-J(\d+)-s(\d+)", name).groups()))


# A dictation or a written production prints a dialogue too, but never opens a langage lesson
# (CI Seereer S20 J3 s018, « Dictée à l'adulte L2 », was read as one).
NOT_LANGAGE = re.compile(r"Production d.écrits|Dictée|Écriture|Ecriture|Graphisme|Poésie|Récitation", re.I)
# « … en se référant au contenu de la séance précédente » (CI Seereer S22 J1 s001): the latest lesson
# opened before it, whatever the day or week.
PREVIOUS_SEANCE = re.compile(r"séance précédente", re.I)


def stages_of(input_):
    titles = " ".join(activity["title"] for activity in input_.get("activities") or [])
    # No activity title: the stage is named in the first line (CP Pulaar S07 J3 s018, « Activité : Exploitation »).
    if not titles:
        titles = input_["text"].split("\n", 1)[0]
    stages = [name for name, pattern in STAGES if pattern.search(titles)]
    # A séance printing the lesson's contents with no activity title is its acquisition (CI Pulaar S17 J1 s001).
    if not stages and OPENS_A_LESSON.search(input_["text"]):
        stages = ["acquisition"]
    return stages


def is_langage(input_):
    # The opener of CI Pulaar S20 J3 is filed « Lecture L1 » but is the KAALGOL (langage) lesson.
    if NOT_LANGAGE.search(input_["discipline"]):
        return False
    return input_["discipline"].startswith("Langage") or OPENS_A_LESSON.search(input_["text"]) is not None


def language_of(input_):
    """L1 and L2 lessons are separate lessons: a French séance never joins a Wolof one (CI Wolof S17 J4 s026)."""
    return "L2" if re.search(r"\bL2\b", input_["discipline"]) else "L1"


def is_opener(entry):
    return "acquisition" in entry["stages"] or OPENS_A_LESSON.search(entry["input"]["text"]) is not None


def langage_entries(manifest):
    entries = []
    for item in manifest:
        input_ = json.load(open(item["input"]))
        stages = stages_of(input_)
        if not stages or not is_langage(input_):
            continue
        entries.append({"key": f"{item['grade']} {item['name']}", "grade": item["grade"], "edition": item["edition"],
                        "name": item["name"], "input": input_, "stages": stages, "language": language_of(input_)})
    return entries


def lesson_of(entry, openers_by_day):
    week, day, number = seance_key(entry["name"])
    earlier_same_day = [opener for opener in openers_by_day.get((week, day), []) if seance_key(opener["name"])[2] < number]
    if PREVIOUS_SEANCE.search(entry["input"]["text"]):
        earlier = [opener for openers in openers_by_day.values() for opener in openers
                   if seance_key(opener["name"]) < (week, day, number)]
        return max(earlier, key=lambda opener: seance_key(opener["name"]), default=None)
    if entry["key"] in N8_MISREAD:
        same_week = [opener for (opener_week, _), openers in openers_by_day.items() if opener_week == week
                     for opener in openers if seance_key(opener["name"]) < (week, day, number)]
        return max(same_week, key=lambda opener: seance_key(opener["name"]), default=None)
    for reference in entry["input"].get("referenced") or []:
        pointed = openers_by_day.get((reference["week"], reference["day"]))
        if pointed:
            return pointed[0]
    return earlier_same_day[-1] if earlier_same_day else None


def place_lines(manifest):
    by_edition = collections.defaultdict(list)
    for entry in langage_entries(manifest):
        by_edition[(entry["grade"], entry["edition"], entry["language"])].append(entry)

    lines = {}
    for stream in by_edition.values():
        stream.sort(key=lambda entry: seance_key(entry["name"]))
        openers_by_day = collections.defaultdict(list)
        for entry in stream:
            if is_opener(entry):
                openers_by_day[seance_key(entry["name"])[:2]].append(entry)

        members = collections.defaultdict(list)
        for entry in stream:
            if is_opener(entry):
                members[entry["key"]].append(entry)
                continue
            opener = lesson_of(entry, openers_by_day)
            if opener:
                members[opener["key"]].append(entry)

        for lesson in members.values():
            if len(lesson) < 2:
                continue
            lesson.sort(key=lambda entry: seance_key(entry["name"]))
            for position, entry in enumerate(lesson, start=1):
                others = []
                for other_position, other in enumerate(lesson, start=1):
                    if other is entry:
                        continue
                    week, day, number = seance_key(other["name"])
                    others.append(f"séance {other_position} ({' et '.join(other['stages'])}) : semaine {week}, jour {day} (fiche s{number:03d})")
                stages = " et ".join(entry["stages"])
                lines[entry["key"]] = f"Séance {position} sur {len(lesson)} de la leçon ({stages}). " + " ; ".join(others).capitalize() + "."
    return lines


if __name__ == "__main__":
    manifest = json.load(open(sys.argv[1]))
    lines = place_lines(manifest)
    old = {f"{item['grade']} {item['name']}": json.load(open(item["fixed"])).get("place") for item in manifest}
    changed = sorted(key for key in set(old) | set(lines) if (old.get(key) or None) != lines.get(key))
    print(len(lines), "place lines;", len(changed), "change")
    for key in changed[: int(sys.argv[2]) if len(sys.argv) > 2 else 0]:
        print(key, "\n   OLD", old.get(key), "\n   NEW", lines.get(key))
    json.dump({"lines": lines, "changed": changed}, open(sys.argv[3] if len(sys.argv) > 3 else "/dev/null", "w"), ensure_ascii=False)
