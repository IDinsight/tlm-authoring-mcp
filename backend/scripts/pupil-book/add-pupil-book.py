#!/usr/bin/env python3
"""
Adds the pupil's book (« Outil de l'élève ») to a reading graph: one `Material` per printed page,
under the edition's `Course`, and a link from every séance to each book page its guide text cites.

    python3 add-pupil-book.py <graph.json> <grade> <read-dir> <out.json> [--notes notes.json] [--report report.md]
                              [--l2-has-own-book]

<read-dir> holds what read-pupil-book.mjs wrote: <grade>-<edition>-t<tome>/p<NNN>.json, edition
in lower case as the Course names it (pulaar, wolof, seereer).

Why pages hang under the Course and not under a « book » node: Learning Commons lets a Course,
a grouping, a lesson or an activity hold a Material, never another Material. The tome and the
page number live in each page's metadata instead.

A séance links to a page with `hasPart` (Activity → Material, canonical). The page is then under
its Course AND under every séance that cites it. A Material whose identifier is not an image
file's URI is not read as a picture, so these pages never reach the picture rules.

A citation is linked only when the page can be the one meant: it exists in the séance's tome and
its printed week is not later than the séance's. Anything else goes to the report, unlinked.

--l2-has-own-book (CP): the French (L2) séances cite a French pupil's book, not this one, so
their citations are reported and never linked. In CI they cite this book's pictures (« Lire
l'image – p.6 ») and are linked like any other.

The word check ignores the book's running footer and header (« Deftere janngoowo - CP Pulaar »):
words the PDF prints on many pages that the model placed in no block.

--notes adds `metadata.bookCheck` to named séances: where the guide's words and the book disagree,
the note says what the book shows. The guide's own words are never changed.

Rerunning is safe: the pages and links a previous run added are removed first (they carry
`metadata.provenance: "read-from-pupil-book"`), and ids are stable.
"""
import json
import re
import sys
import unicodedata
import uuid
from collections import Counter, defaultdict
from pathlib import Path

SALT = uuid.UUID("6b1f3c2e-9d4a-5e7b-8c1d-2f3a4b5c6d7e")   # the reading converter's own salt
PROVENANCE = "read-from-pupil-book"
NOW = "2026-12-16T00:00:00Z"

# « p.10 », « p. 10 », « p.10-11 », « pages 25-27 », « p.106 et 107 » → the first and last page.
CITATION = re.compile(r"\bp(?:ages?|\.)\s?(\d{1,3})(?:\s?(?:-|–|à|et)\s?(\d{1,3}))?", re.IGNORECASE)
# A page of the teacher's guide, not of the pupil's book: « guide p.45 », « voir p.87 »,
# « en se référant au contenu de la semaine 2 jour 2 page 36 ».
GUIDE_CITATION = re.compile(r"(guide[^.\n]{0,25}|voir\s+|jour\s+\d+,?\s+(?:à la\s+)?)$", re.IGNORECASE)


def stable_id(*parts):
    return str(uuid.uuid5(SALT, "|".join(str(part) for part in parts)))


def option(args, name):
    return args[args.index(name) + 1] if name in args else None


# ─── The pages, as read ──────────────────────────────────────────────────────

def load_pages(read_dir, grade):
    """{(edition, tome): {page: reading}} for every book read for this grade."""
    books = {}
    for folder in sorted(Path(read_dir).glob(f"{grade}-*-t*")):
        match = re.fullmatch(rf"{grade}-(\w+)-t(\d)", folder.name)
        if not match:
            continue
        edition, tome = match.group(1), int(match.group(2))
        readings = [json.loads(f.read_text()) for f in folder.glob("p*.json")]
        furniture = running_words(readings)
        for reading in readings:
            reading["furniture"] = furniture
        books[(edition, tome)] = {reading["page"]: reading for reading in readings}
    return books


def model_words(reading):
    headings = [block["heading"] for block in reading["blocks"]]
    parts = [reading["titre"]] if reading["titre"] not in headings else []
    for block in reading["blocks"]:
        parts.append(block["heading"])
        parts.extend(row["text"] for row in block["rows"])
    return printed_words(" ".join(parts))


def running_words(readings):
    """The book's running footer and header words (« Deftere janngoowo - CP Pulaar »,
    « Yontere 4 Winndannde 11 »): words the PDF prints on many pages that the model,
    rightly, did not place in any block."""
    unplaced = Counter()
    for reading in readings:
        unplaced.update(set(printed_words(reading["pdfText"])) - set(model_words(reading)))
    threshold = max(5, len(readings) // 10)
    return {word for word, pages in unplaced.items() if pages >= threshold}


def printed_words(text):
    """The words a page prints, minus its page number and week/lesson header, sorted."""
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"SEMAINE\s+\d+|Le[çc]on\s+\d+", " ", text, flags=re.IGNORECASE)
    return sorted(word for word in text.split() if not word.isdigit())


def words_match_pdf(reading):
    """Did the model place exactly the PDF's words, page furniture aside?"""
    furniture = reading.get("furniture", set())
    placed = [word for word in model_words(reading) if word not in furniture]
    printed = [word for word in printed_words(reading["pdfText"]) if word not in furniture]
    return placed == printed


def block_lines(block):
    marker = block["marker"].strip()
    title = f"Sous le {marker}" if marker and marker not in ("maison", "élève") else (marker.capitalize() if marker else "")
    if block["heading"]:
        title = f"{title} — {block['heading']}" if title else block["heading"]
    lines = [f"{title} :"] if title else []
    for row in block["rows"]:
        lines.append(f"{row['symbol']} {row['text']}".strip())
    return lines


def page_content(reading, heading):
    """What the page shows, in reading order. When the model's words differ from the PDF's, the
    PDF text is given instead of the model's layout: the letters are what a fiche must get right."""
    lines = [heading]
    if words_match_pdf(reading):
        for block in reading["blocks"]:
            lines.extend(block_lines(block))
    else:
        text = " ".join(reading["pdfText"].split())
        if text:
            lines.append(f"Texte de la page : {text}")
    if reading["pictures"]:
        lines.append("Images : " + " ".join(reading["pictures"]))
    return "\n".join(lines)


# ─── The graph ───────────────────────────────────────────────────────────────

class Graph:
    def __init__(self, envelope):
        self.nodes = envelope["nodes"]
        self.edges = envelope["relationships"]
        self.strip_previous_run()
        self.by_id = {node["id"]: node for node in self.nodes}
        self.parent = {}
        for edge in self.edges:
            if edge["type"] == "hasPart":
                self.parent.setdefault(edge["end"], edge["start"])
        self.edge_keys = {(e["type"], e["start"], e["end"]) for e in self.edges}

    def strip_previous_run(self):
        ours = {n["id"] for n in self.nodes if (n["properties"].get("metadata") or {}).get("provenance") == PROVENANCE}
        self.nodes[:] = [n for n in self.nodes if n["id"] not in ours]
        self.edges[:] = [e for e in self.edges if e["start"] not in ours and e["end"] not in ours]
        for node in self.nodes:
            (node["properties"].get("metadata") or {}).pop("bookCheck", None)

    def course_of(self, node_id):
        while node_id in self.parent:
            node_id = self.parent[node_id]
        node = self.by_id[node_id]
        return node if node["labels"] == ["Course"] else None

    def add_node(self, node):
        self.nodes.append(node)
        self.by_id[node["id"]] = node

    def add_edge(self, kind, start, end):
        if (kind, start, end) in self.edge_keys:
            return
        self.edge_keys.add((kind, start, end))
        edge_id = stable_id("pupil-book", "edge", kind, start, end)
        self.edges.append({"id": edge_id, "type": kind, "start": start, "end": end,
                           "properties": {"identifier": edge_id, "relationshipType": kind}})


def edition_of(course):
    return course["properties"]["metadata"]["firstLanguage"].lower()


def page_node(course, grade, edition, tome, reading):
    page = reading["page"]
    name = f"Outil de l'élève, Tome {tome}, p. {page}"
    where = [f"Semaine {reading['semaine']}" if reading["semaine"] else "", f"Leçon {reading['lecon']}" if reading["lecon"] else "", reading["titre"]]
    heading = " — ".join(part for part in [name, ", ".join(p for p in where if p)] if part)
    node_id = stable_id("pupil-book", grade, edition, tome, page)
    first_language = course["properties"]["metadata"]["firstLanguage"]
    properties = {
        "identifier": node_id,
        "academicSubject": course["properties"].get("academicSubject"),
        "author": "Ministère de l’Éducation nationale",
        "license": "All rights reserved (source PDF)",
        "provider": "IDinsight | Learning Commons",
        "attributionStatement": f"© RÉPUBLIQUE DU SÉNÉGAL, Ministère de l’Éducation nationale, 2023. Source: Outil de l’élève, Lecture {grade.upper()} – {first_language}, Tome {tome}.",
        "inLanguage": "fr",
        "audience": "student",
        "educationalUse": "Instruction",
        "materialType": "Core",
        "name": name,
        "description": name,
        "normalizedType": "Material",
        "content": page_content(reading, heading),
        "providerDateCreated": NOW,
        "providerDateModified": NOW,
        "metadata": {
            "provenance": PROVENANCE,
            "pupilBook": {"tome": tome, "page": page, "pageKind": reading["pageKind"],
                          "week": reading["semaine"] or None, "lesson": reading["lecon"] or None},
            "blocks": reading["blocks"],
            "pictures": reading["pictures"],
            "wordsMatchPdf": words_match_pdf(reading),
            "readBy": reading["usage"]["model"],
        },
    }
    return {"id": node_id, "labels": ["Material"], "properties": properties}


def citations(text):
    """(first, last) book pages a guide text cites, leaving out pages of the guide itself."""
    for match in CITATION.finditer(text or ""):
        if GUIDE_CITATION.search(text[max(0, match.start() - 40):match.start()]):
            continue
        first = int(match.group(1))
        last = int(match.group(2)) if match.group(2) else first
        if last < first or last - first > 4:
            last = first
        yield first, last


ROW_SYMBOLS = set("★▲■●♥☾")
LONE_CITATION = re.compile(r"^\s*p\.\s?(\d{1,3})\s*$")
HEADER_LINE = re.compile(r":|\bmin\b|Étape|Activité", re.IGNORECASE)


def tables_before_citations(text):
    """(page, table lines) for each « p.N » printed alone on its line, with the table lines just
    above it: that is how the guide shows what a pupil's book page holds."""
    table = []
    for line in (text or "").split("\n"):
        lone = LONE_CITATION.match(line)
        if lone:
            if table:
                yield int(lone.group(1)), table
            table = []
        elif HEADER_LINE.search(line):
            table = []
        elif line.strip():
            table.append(line)


def is_prose(line):
    """A French instruction or a bracketed gloss beside a citation, not a copy of the page."""
    return "[" in line or "alphabet" in line.lower() or line.rstrip().endswith((".", "?", "!")) or len(line.split()) > 12


# The glottal stop is written ' or ʔ in the guides and ʼ / Ɂ in the books: one letter.
GLOTTAL = str.maketrans({"'": "ʼ", "’": "ʼ", "ʔ": "Ɂ"})
# A small grey bird the model may call any of these, and a guide calls « canard » or « coq ».
BIRDS = {"canard", "oie", "oiseau", "poule", "coq", "cane", "pintade"}


def same_marker(said, drawn):
    return said == drawn or (said in BIRDS and drawn in BIRDS)


def spread(page):
    """A citation names one page; the book prints on two facing pages (even left, odd right)."""
    return (page, page + 1) if page % 2 == 0 else (page - 1, page)


def tokens(line):
    line = unicodedata.normalize("NFC", line)
    return [t for t in re.split(r"[\s|]+", line) if t and t not in ROW_SYMBOLS and t not in ("-", "–", "/")]


def on_the_spread(token, page_words):
    """Is a guide token printed on the spread? A syllable cut out of a printed word (« feg » in
    « feggere ») and a letter pair (« Kk » for « K k ») count as printed."""
    token = token.translate(GLOTTAL)
    page_words = {word.translate(GLOTTAL) for word in page_words}
    if token in page_words:
        return True
    lowered = token.lower()
    if any(lowered in word.lower() for word in page_words):
        return True
    return len(token) == 2 and token[0].lower() == token[1].lower() and {token[0], token[1]} <= page_words


def spread_name(pages):
    return f"p.{pages[0]}" if len(pages) == 1 else f"p.{pages[0]}-{pages[-1]}"


def disagreements(table, readings):
    """What a guide table says that its book spread does not show, as French notes: words printed
    on neither page, and a row the guide marks with another symbol than the book."""
    table = [line for line in table if not is_prose(line)]
    page_words = {word for reading in readings for word in printed_words(reading["pdfText"])}
    page_words |= {part for word in page_words for part in re.split(r"[-/]", word) if part}
    where = spread_name([reading["page"] for reading in readings])
    notes = []
    missing = [t for line in table for t in tokens(line) if not on_the_spread(t, page_words)]
    if missing:
        notes.append(("mots", f"Le guide cite « {' '.join(missing)} » avec cette page ; l'outil de l'élève ne l'imprime pas ({where})."))
    rows = [(row["symbol"], tokens(row["text"])) for reading in readings for block in reading["blocks"] for row in block["rows"]]
    for line in table:
        symbol = line.strip()[:1]
        letters = tokens(line)
        if symbol not in ROW_SYMBOLS or not letters:
            continue
        same_row = [row_symbol for row_symbol, items in rows if items and set(letters) <= set(items) and len(items) <= len(letters) + 1]
        if same_row and symbol not in same_row:
            notes.append(("symbole", f"Le guide marque « {' '.join(letters)} » du symbole {symbol} ; dans l'outil de l'élève ({where}), cette rangée porte {same_row[0]}."))
    return notes


MARKER_CITATION = re.compile(r"sous le (\w+)[^\n]{0,80}?\b(?:page|p\.)\s?(\d{1,3})|(?:page|p\.)\s?(\d{1,3})[^\n]{0,80}?sous le (\w+)", re.IGNORECASE)


def marker_disagreements(text, book):
    """« sous le mouton » said of a page where no block sits under a sheep."""
    for match in MARKER_CITATION.finditer(text or ""):
        marker = (match.group(1) or match.group(4)).lower()
        page = int(match.group(2) or match.group(3))
        readings = [book[p] for p in spread(page) if p in book]
        if not readings:
            continue
        markers = sorted({block["marker"] for reading in readings for block in reading["blocks"] if block["marker"]})
        if not any(same_marker(marker, drawn) for drawn in markers):
            where = spread_name([reading["page"] for reading in readings])
            yield page, ("dessin", f"Le guide dit « sous le {marker} » pour la p.{page} ; dans l'outil de l'élève ({where}), les rangées sont sous : {', '.join(markers) or 'aucun dessin'}.")


def main():
    args = sys.argv[1:]
    graph_path, grade, read_dir, out_path = args[:4]
    graph = Graph(json.loads(Path(graph_path).read_text()))
    books = load_pages(read_dir, grade)
    second_language_has_own_book = "--l2-has-own-book" in args
    report = defaultdict(list)
    counts = Counter()

    courses = [n for n in graph.nodes if n["labels"] == ["Course"]]
    page_ids = {}
    for course in courses:
        edition = edition_of(course)
        for (book_edition, tome), pages in sorted(books.items()):
            if book_edition != edition:
                continue
            for page, reading in sorted(pages.items()):
                node = page_node(course, grade, edition, tome, reading)
                graph.add_node(node)
                graph.add_edge("hasPart", course["id"], node["id"])
                page_ids[(edition, tome, page)] = node
                counts["pages"] += 1
                if not words_match_pdf(reading):
                    report["Pages whose model reading differs from the PDF words (PDF text kept)"].append(f"{edition} T{tome} p.{page}")

    for activity in [n for n in graph.nodes if n["labels"] == ["Activity"]]:
        course = graph.course_of(activity["id"])
        if not course:
            continue
        edition = edition_of(course)
        meta = activity["properties"].get("metadata") or {}
        tome, week = (meta.get("source") or {}).get("tome"), meta.get("week")
        if second_language_has_own_book and meta.get("language") == "L2":
            for first, last in citations(activity["properties"].get("content")):
                report["French (L2) séances citing the French pupil's book, not in the graph (not linked)"].append(
                    f"{edition} T{tome} s.{week}/j{meta.get('day')}/séance {meta.get('seance')} cites p.{first}")
            continue
        for first, last in citations(activity["properties"].get("content")):
            for page in range(first, last + 1):
                target = page_ids.get((edition, tome, page))
                where = f"{edition} T{tome} s.{week}/j{meta.get('day')}/séance {meta.get('seance')} cites p.{page}"
                if not target:
                    if where not in report["Cited pages the book does not have (not linked)"]:
                        report["Cited pages the book does not have (not linked)"].append(where)
                    continue
                page_week = target["properties"]["metadata"]["pupilBook"]["week"]
                if page_week and week and page_week > week:
                    report["Cited pages from a later week than the séance (not linked)"].append(f"{where} (page is week {page_week})")
                    continue
                graph.add_edge("hasPart", activity["id"], target["id"])
                counts["links"] += 1
        book = books.get((edition, tome), {})
        findings = []
        for page, table in tables_before_citations(activity["properties"].get("content")):
            readings = [book[p] for p in spread(page) if p in book]
            if readings and all(words_match_pdf(reading) for reading in readings):
                findings += [(page, note) for note in disagreements(table, readings)]
        findings += list(marker_disagreements(activity["properties"].get("content"), book))
        for page, (kind, note) in findings:
            meta.setdefault("bookCheck", []).append({"tome": tome, "page": page, "kind": kind, "note": note,
                                                     "by": "comparaison automatique guide / outil de l'élève", "checkedOn": NOW[:10]})
            report[f"Guide and book disagree — {kind} (note written)"].append(
                f"{edition} T{tome} s.{week}/j{meta.get('day')}/séance {meta.get('seance')}: {note}")
            counts["notes"] += 1

    notes_path = option(args, "--notes")
    for note in json.loads(Path(notes_path).read_text()).get(grade, []) if notes_path else []:
        matches = [a for a in graph.nodes if a["labels"] == ["Activity"] and graph.course_of(a["id"])
                   and edition_of(graph.course_of(a["id"])) == note["edition"]
                   and all((a["properties"].get("metadata") or {}).get(k) == note[k] for k in ("week", "day", "seance"))
                   and a["properties"].get("description") == note["title"]]
        if len(matches) != 1:
            report["Notes that match no single séance (not written)"].append(json.dumps(note, ensure_ascii=False))
            continue
        matches[0]["properties"]["metadata"].setdefault("bookCheck", []).append(
            {"tome": note["tome"], "page": note["page"], "kind": note["kind"], "note": note["note"],
             "by": note["by"], "checkedOn": note["checkedOn"]})
        counts["notes"] += 1

    Path(out_path).write_text(json.dumps({"nodes": graph.nodes, "relationships": graph.edges}, ensure_ascii=False, indent=1))
    lines = [f"# Pupil's book → {grade.upper()} reading graph", "",
             f"{counts['pages']} pages added, {counts['links']} séance→page links, {counts['notes']} notes.", ""]
    for title, items in report.items():
        lines += [f"## {title} ({len(items)})", ""] + [f"- {item}" for item in items] + [""]
    report_path = option(args, "--report")
    if report_path:
        Path(report_path).write_text("\n".join(lines))
    print("\n".join(lines[:3] + [f"{title}: {len(items)}" for title, items in report.items()]))


if __name__ == "__main__":
    main()
