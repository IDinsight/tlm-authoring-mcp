"""
Langage lessons: the 13 n°8 séances rebuilt on their own week, and every « Place dans la leçon »
line recomputed from what the guide says each séance works on (place-lines.py).

    python3 apply-langage-5b.py <manifest.json> <identities.json> <out_dir>

Runs after apply-review-rules-5.py (its output is this script's input).
"""
import collections
import copy
import importlib.util
import json
import re
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import n8_lessons  # noqa: E402

spec = importlib.util.spec_from_file_location("place_lines", os.path.join(HERE, "place-lines.py"))
place_lines = importlib.util.module_from_spec(spec)
spec.loader.exec_module(place_lines)

APPROVED_AS_IS = {
    "CP Seereer-S08-J5-s035", "CP Seereer-S12-J5-s033", "CP Wolof-S10-J5-s035", "CP Wolof-S17-J2-s006",
    "CP Wolof-S18-J3-s017", "CP Wolof-S21-J4-s030", "CP Wolof-S22-J2-s011",
}

# « Répètenwt » is a typo the Wolof writer runs left in a few fiches.
TYPOS = {"Répètenwt": "Répètent"}


def fix_typos(content):
    text = json.dumps(content, ensure_ascii=False)
    for wrong, right in TYPOS.items():
        text = text.replace(wrong, right)
    return json.loads(text)


# The guide's pointer, kept for a teacher holding the guide: « … le contenu de la Semaine 16 Jour 1 à la page 33 ».
# « contenu de la 16 Jour 4 à la page 55 » (CI Pulaar S18 J4) drops the word « Semaine ».
GUIDE_POINTER = re.compile(r"contenu de la (?:Semaine )?(\d+) Jour (\d+),? à la page (\d+)")


def misprint_note(item, key):
    """« [à vérifier : …] » naming the week the guide prints and the week this fiche follows."""
    found = GUIDE_POINTER.search(json.load(open(item["input"]))["text"])
    if not found:
        return ""
    week, day, page = found.groups()
    lesson = n8_lessons.L1_LESSONS.get(key) or n8_lessons.L2_LESSONS[key]
    # Paraphrased, not quoted: the guide's own wording varies (« contenu de la 16 Jour 4 », CI Pulaar S18 J4).
    return (f" [à vérifier : le guide renvoie à la semaine {week}, jour {day}, page {page} ; cette fiche suit "
            f"le contenu de la Semaine {lesson['week']} Jour {lesson['day']} (p. {lesson['page']}), celui de la semaine en cours]")


def main(manifest_path, identities_path, out_dir):
    manifest = json.load(open(manifest_path))
    identities = json.load(open(identities_path))
    places = place_lines.place_lines(manifest)

    report = collections.defaultdict(list)
    out_manifest = []
    for item in manifest:
        key = f"{item['grade']} {item['name']}"
        content = json.load(open(item["fixed"]))
        original = copy.deepcopy(content)

        if key in APPROVED_AS_IS:
            out_manifest.append(item)
            continue
        if key in n8_lessons.REBUILT:
            content = n8_lessons.rebuild(key, content)
            content["contenu"] += misprint_note(item, key)
            opener = n8_lessons.opener_of(key)
            identities[key] = copy.deepcopy(identities[opener])
            report[key].append("n8-own-week")

        new_place = places.get(key)
        if (content.get("place") or None) != new_place:
            if new_place:
                content["place"] = new_place
            else:
                content.pop("place", None)
            report[key].append("place")

        content = fix_typos(content)
        if content != original and "place" not in report[key] and "n8-own-week" not in report[key]:
            report[key].append("typo")

        fixed = item["fixed"]
        if content != original:
            folder = os.path.join(out_dir, item["grade"])
            os.makedirs(folder, exist_ok=True)
            fixed = os.path.join(folder, f"{item['name']}.json")
            json.dump(content, open(fixed, "w"), ensure_ascii=False, indent=1)
        else:
            report.pop(key, None)
        out_manifest.append({**item, "fixed": fixed})

    os.makedirs(out_dir, exist_ok=True)
    json.dump(out_manifest, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    json.dump(identities, open(os.path.join(out_dir, "identities.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(out_dir, "report.json"), "w"), ensure_ascii=False, indent=1)
    totals = collections.Counter(rule for rules in report.values() for rule in rules)
    print(f"{len(report)} fiches changed:", dict(totals))


if __name__ == "__main__":
    main(*sys.argv[1:4])
