"""
fill-fluency-text.py · print the text a fluency séance rereads

A « Développement de la fluidité » séance rereads a text the class has already read, but the guide
often does not say which. The fiche then printed « Le texte à relire [le guide ne précise pas :
lequel] ». The inspector's rule (sample n°9, CI Pulaar week 17): it is the text of that week's
« Lecture et compréhension de petits textes » lesson, e.g. « Caali maama am », read on day 4.

For each such fiche this script takes that text from the earlier lesson's guide page and writes it
into the fiche's « Contenu » and « Matériel », dropping the « which text? » marks it answers. It
uses no model. It leaves a fiche alone when the fiche already prints or names a text, when the
guide names one, or when the fiche cites a different page (CI day 5 pupil pages from week 17 on
carry their own fluency text). Defect entry: DEFECTS.md, D25.

  python3 -I fill-fluency-text.py --manifest <fiches.json> [--current <corrected.json>]
                                  --out <dir> [--report <report.json>] [--write]

--manifest  every fiche of the run: [{grade, edition, name, input, content}], name like
            "Pulaar-S17-J5-s031" (week, day, séance).
--current   fiches whose content was corrected after the run: [{grade, name, fixed}]; the
            corrected file is read instead of `content`.
Dry run unless --write, which writes <out>/<grade>/<name>.json (the fiche content, corrected).
"""
import argparse
import collections
import json
import os
import re
import unicodedata

FLUENCY_ACTIVITY = re.compile(r"fluidit", re.I)

# The activity whose text a fluency séance rereads, as the guides name it.
READING_ACTIVITY = re.compile(
    r"lecture et compr[ée]hension (de petits textes|d.un (petit )?texte)"
    r"|[ée]tude de texte|lecture de petits textes",
    re.I,
)

# « [le guide ne précise pas : quel texte ; la conduite de l'activité] »: once the text is printed,
# only the parts about the text are answered, so « la conduite de l'activité » must stay.
GAP_MARK = re.compile(r"\s*\[(le guide ne précise pas|à vérifier)\s*:\s*([^\]]*)\]", re.I)
ASKS_WHICH_TEXT = re.compile(r"texte|lequel|support|outil où", re.I)

# A « title » that is really the pupil book's name, e.g. Outil de l'élève « A cang ».
BOOK_NAME = re.compile(r"outil|cang|taro|njàng|téere|safe no|deftere", re.I)

GENERIC_MATERIAL = re.compile(r"^Le texte (à relire|de la leçon|à la page \d+)\.?")


def read_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def week_day_seance(name):
    """"Pulaar-S17-J5-s031" → (17, 5, 31)."""
    match = re.match(r"\w+-S(\d+)-J(\d+)-s(\d+)", name)
    return int(match[1]), int(match[2]), int(match[3])


def comparable(text):
    """Letters and digits only, so « Caali maama am » matches whatever spacing or quotes a fiche used."""
    normalized = unicodedata.normalize("NFC", text)
    return re.sub(r"\W+", "", normalized).lower()


def drop_which_text_marks(text):
    def keep_other_parts(mark):
        parts = [part.strip() for part in mark.group(2).split(";")]
        other_parts = [part for part in parts if not ASKS_WHICH_TEXT.search(part)]
        if not other_parts:
            return ""
        return f" [{mark.group(1)} : {' ; '.join(other_parts)}]"

    return GAP_MARK.sub(keep_other_parts, text)


def reading_text(guide_text):
    """
    The (title, body) the guide prints under « Étape N : Lire le texte », or None.

    The step reads: an instruction to the teacher (« E fait lire… »), the title, the text, then the
    next step. None when the guide only points to the pupil book, e.g. « Lire le texte – p. 22 ».
    """
    lines = guide_text.split("\n")
    heading = re.compile(r"^[ÉE]tape \d+ ?: ?Lire (le|les phrases du) texte", re.I)
    start = next((index for index, line in enumerate(lines) if heading.search(line)), None)
    if start is None:
        return None

    following = [line.strip() for line in lines[start + 1:]]
    printed = [line for line in following if line and not re.match(r"^(E |E\b|\[|LVs)", line)]
    if len(printed) < 2:
        return None

    title = printed[0]
    body = []
    for line in printed[1:]:
        if re.match(r"^([ÉE]tape|Vérification|Confirmation|\d+\.|[a-z]\. )", line):
            break
        body.append(line)

    if not body or len(title) > 70:
        return None
    return title.rstrip("."), " ".join(body)


def pupil_book_page(lesson_input, lesson_content):
    """« Tome 1, p. 22 » from the lesson's material line, else « p. 22 » from its guide text."""
    material = lesson_content.get("materiel") or ""
    match = re.search(r"(Tome \d+, )?p\. ?(\d+)", material)
    if match is None:
        match = re.search(r"p\.(\d+)", lesson_input["text"])
    if match is None:
        return None
    return match.group(0).replace("p.", "p. ").replace("p.  ", "p. ")


class Fiches:
    """The run's fiches, their inputs, and each one's current content."""

    def __init__(self, manifest_path, current_path):
        self.entries = [(entry, read_json(entry["input"])) for entry in read_json(manifest_path)]
        corrected = read_json(current_path) if current_path else []
        self.corrected_path = {(item["grade"], item["name"]): item["fixed"] for item in corrected}
        self.by_week = collections.defaultdict(list)
        for entry, fiche_input in self.entries:
            week = week_day_seance(entry["name"])[0]
            self.by_week[(entry["grade"], entry["edition"], week)].append((entry, fiche_input))

    def content(self, entry):
        key = (entry["grade"], entry["name"])
        return read_json(self.corrected_path.get(key, entry["content"]))

    def reading_lesson_before(self, entry, fiche_input):
        """The same week's last earlier reading lesson in the same language (L1 or L2), or None."""
        week, day, seance = week_day_seance(entry["name"])
        same_week = self.by_week[(entry["grade"], entry["edition"], week)]
        earlier = []
        for other, other_input in same_week:
            other_day_seance = week_day_seance(other["name"])[1:]
            if other_day_seance >= (day, seance):
                continue
            if other_input["language"] != fiche_input["language"]:
                continue
            activity_titles = " ".join(activity["title"] for activity in other_input["activities"])
            if READING_ACTIVITY.search(activity_titles):
                earlier.append((other, other_input))
        return earlier[-1] if earlier else None


def why_left_alone(fiche_input, content, title, body, source_page):
    """The reason this fiche keeps its own text, or None when it should get the week's text."""
    printed = json.dumps(content, ensure_ascii=False)
    if comparable(body)[:40] in comparable(printed):
        return "already printed"
    if re.search(r"p\. ?\d+|«", fiche_input["text"]):
        return "guide names its own text"

    material = content.get("materiel") or ""
    said = material + " " + content["contenu"]
    said_outside_marks = re.sub(r"\[[^\]]*\]", "", said)
    quoted = re.findall(r"«\s*([^»]+?)\s*»", said_outside_marks)
    named_texts = [text for text in quoted if not BOOK_NAME.search(text)]
    if named_texts:
        return "fiche names a text"

    cited_pages = set(re.findall(r"p(?:age|\.)\s?(\d+)", said))
    source_page_number = re.search(r"(\d+)$", source_page or "")
    same_page = source_page_number and cited_pages == {source_page_number[1]}
    if cited_pages and not same_page:
        return "fiche cites another page"
    return None


def with_text(content, title, body, source, source_input, source_page):
    """The fiche content with the reread text in « Contenu » and « Matériel »."""
    source_day = week_day_seance(source["name"])[1]
    reading_activity = next(a["title"] for a in source_input["activities"] if READING_ACTIVITY.search(a["title"]))
    activity_number = reading_activity.split(":")[0].strip()

    if source_page:
        where = f"outil de l'élève, {source_page}"
    else:
        # e.g. « Caali maama am » is printed in the guide only, not in the pupil book.
        header = source_input["header"]
        where = f"texte du guide de l'enseignant, tome {header.get('tome')}, p. {header['pages'][0]}"

    contenu = drop_which_text_marks(content["contenu"]).rstrip(" .")
    contenu += f" — texte « {title} », déjà lu au Jour {source_day} ({activity_number}) : « {body} »"

    other_material = drop_which_text_marks(content.get("materiel") or "")
    other_material = GENERIC_MATERIAL.sub("", other_material).strip(" ;.")
    materiel = f"Texte « {title} » ({where}), déjà lu au Jour {source_day}"
    if other_material:
        materiel += f" ; {other_material}"

    phases = []
    for phase in content["phases"]:
        teacher = [drop_which_text_marks(line) for line in phase["enseignant"]]
        pupils = [drop_which_text_marks(line) for line in phase["eleves"]]
        phases.append({**phase, "enseignant": teacher, "eleves": pupils})

    return {**content, "contenu": contenu, "materiel": materiel, "phases": phases}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--current")
    parser.add_argument("--out", required=True)
    parser.add_argument("--report")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()

    fiches = Fiches(args.manifest, args.current)
    report = []
    for entry, fiche_input in fiches.entries:
        if not any(FLUENCY_ACTIVITY.search(activity["title"]) for activity in fiche_input["activities"]):
            continue
        row = {"grade": entry["grade"], "name": entry["name"]}

        source_pair = fiches.reading_lesson_before(entry, fiche_input)
        if source_pair is None:
            report.append({**row, "outcome": "no reading lesson that week"})
            continue
        source, source_input = source_pair
        row["source"] = source["name"]

        text = reading_text(source_input["text"])
        if text is None:
            report.append({**row, "outcome": "guide prints no text there"})
            continue
        title, body = text

        content = fiches.content(entry)
        source_page = pupil_book_page(source_input, fiches.content(source))
        reason = why_left_alone(fiche_input, content, title, body, source_page)
        if reason:
            report.append({**row, "outcome": reason})
            continue

        report.append({**row, "outcome": "filled", "text": title})
        if args.write:
            corrected = with_text(content, title, body, source, source_input, source_page)
            out_path = os.path.join(args.out, entry["grade"], entry["name"] + ".json")
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            with open(out_path, "w", encoding="utf-8") as handle:
                json.dump(corrected, handle, ensure_ascii=False, indent=1)

    print(collections.Counter(row["outcome"] for row in report))
    if args.report:
        with open(args.report, "w", encoding="utf-8") as handle:
            json.dump(report, handle, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
