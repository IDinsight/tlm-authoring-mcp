"""Compare pydelity's document.json reading of a CI reading guide with our graph, day by day.

Used when pydelity's last step (filling our schema, domain.json) is unavailable: document.json
already holds every line of the pages, copied by code, plus the page header that names each
page's week, lesson and day. Two kinds of disagreement are listed:

- structure: the séances of a day (their order, discipline and number), and the lesson number;
- words: a word one reading holds more often than the other, within the same day. Comparing a
  whole day at a time makes the result independent of how each reading cut the day into séances;
  each word is then pinned to the séance that holds it.

Usage:
  python compare-pydelity-document.py <knowledge_graph.json> <edition> <first_week> <last_week> \
      <document.json> <out.csv>
"""

import collections
import csv
import difflib
import importlib.util
import json
import pathlib
import re
import sys

# The graph reader and the word rules are shared with the domain.json comparison.
_spec = importlib.util.spec_from_file_location(
    "compare_pydelity", pathlib.Path(__file__).with_name("compare-pydelity.py"))
shared = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(shared)

PRINTED_PAGE_OFFSET = 173  # page index 0 of the cut PDF is printed page 173 (set by --first-page)


# ---------- pydelity's reading ----------

def unit_text(unit):
    """Every piece of text a unit copied from the page; model-written figure descriptions are left out."""
    pieces = []
    text = unit.get("text")
    if isinstance(text, dict) and text.get("text"):
        pieces.append(text["text"])
    for entry in unit.get("entries") or []:
        if (entry.get("text") or {}).get("text"):
            # The list letter or number (« a. », « 1. ») is kept apart from the item; our graph keeps it inline.
            marker = entry.get("marker") or ""
            pieces.append(f"{marker} {entry['text']['text']}".strip())
    table = unit.get("table")
    if table:
        for table_row in table["rows"]:
            for cell in table_row:
                if cell and (cell.get("text") or {}).get("text"):
                    pieces.append(cell["text"]["text"])
    figure = unit.get("figure")
    if figure and isinstance(figure.get("text"), dict) and figure["text"].get("text"):
        pieces.append(figure["text"]["text"])
    return "\n".join(pieces)


def page_headers(document):
    """{page index: {'Semaine': 12, 'Leçon': 31, 'Jour': 1}} from the repeated page header."""
    headers = collections.defaultdict(dict)
    for unit in document["furniture"]:
        match = re.fullmatch(r"(Semaine|Leçon|Jour)\s+(\d+)", unit_text(unit).strip())
        if match:
            headers[unit["pages"][0]][match.group(1)] = int(match.group(2))
    return headers


def is_seance_heading(unit):
    text = unit_text(unit).strip()
    return unit.get("label") == "Session" or text.startswith("Activités pour la maison")


def load_document_days(document_path):
    """{(week, day): {'lesson': n, 'seances': [{heading, text, pages}]}} in reading order."""
    document = json.load(open(document_path))
    headers = page_headers(document)
    days = {}
    current = None
    for unit in document["units"]:
        page = unit["pages"][0]
        header = headers.get(page, {})
        key = (header.get("Semaine"), header.get("Jour"))
        day = days.setdefault(key, {"lesson": header.get("Leçon"), "seances": [], "odd_pages": {}})
        if header.get("Leçon") != day["lesson"]:
            # The guide's own header names another lesson on this page: a misprint in the guide.
            day["odd_pages"][page + PRINTED_PAGE_OFFSET] = header.get("Leçon")
        if is_seance_heading(unit) or not day["seances"]:
            current = {"heading": unit_text(unit).strip() if is_seance_heading(unit) else "(text before any heading)",
                       "text": "", "pages": set()}
            day["seances"].append(current)
        current = day["seances"][-1]
        current["text"] += "\n" + unit_text(unit)
        current["pages"].update(p + PRINTED_PAGE_OFFSET for p in unit["pages"])
    return days


# ---------- comparing ----------

def discipline_of(heading):
    """'Lecture L1 : Remédiation ciblée   Séance 5' → 'lecture l1 : remédiation ciblée'."""
    heading = shared.normalized(heading)
    heading = re.split(r"\s+Séance\s+\d+", heading)[0]
    heading = heading.replace("–", " ").replace("-", " ")
    return re.sub(r"\s+", " ", heading).lower().strip(" :")


def seance_number_of(heading):
    match = re.search(r"Séance\s+(\d+)", heading)
    return int(match.group(1)) if match else None


def holder_of(word, seances, text_of):
    for seance in seances:
        if word in shared.words(text_of(seance)):
            return seance
    return None


def compare_day(where, ours, theirs, lesson_in_graph):
    graph_seances, pydelity_seances = ours, theirs["seances"]
    if theirs["lesson"] != lesson_in_graph:
        yield shared.row(where, "", "lesson number", lesson_in_graph, theirs["lesson"],
                         sorted({p for s in pydelity_seances for p in s["pages"]}))

    for page, lesson in sorted(theirs["odd_pages"].items()):
        yield shared.row(where, "", "lesson number in the guide's page header",
                         lesson_in_graph, f"{lesson} (page {page} only)", [page])

    # Structure: align the two lists of séances by discipline, then compare numbers.
    graph_names = [discipline_of(s["discipline"]) for s in graph_seances]
    pydelity_names = [discipline_of(s["heading"]) for s in pydelity_seances]
    matcher = difflib.SequenceMatcher(a=graph_names, b=pydelity_names, autojunk=False)
    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for mine, other in zip(graph_seances[i1:i2], pydelity_seances[j1:j2]):
                if mine["seance_number"] != seance_number_of(other["heading"]) and seance_number_of(other["heading"]):
                    yield shared.row(where, mine["discipline"], "séance number",
                                     mine["seance_number"], seance_number_of(other["heading"]), mine["pages"])
        else:
            yield shared.row(where, "", f"séances ({tag})",
                             " / ".join(s["discipline"] for s in graph_seances[i1:i2]) or "none",
                             " / ".join(s["heading"] for s in pydelity_seances[j1:j2]) or "none",
                             sorted({p for s in graph_seances[i1:i2] for p in s["pages"]}))

    # Words: the whole day at once, each difference pinned to the séance that holds it.
    graph_text = "\n".join(s["text"] for s in graph_seances)
    pydelity_text = "\n".join(s["text"] for s in pydelity_seances)
    only_graph, only_pydelity = shared.word_difference(graph_text, pydelity_text)
    by_seance = collections.defaultdict(lambda: [collections.Counter(), collections.Counter(), set()])
    for word, count in only_graph.items():
        seance = holder_of(word, graph_seances, lambda s: s["text"])
        label = seance["discipline"] if seance else "?"
        by_seance[label][0][word] = count
        by_seance[label][2].update(seance["pages"] if seance else [])
    for word, count in only_pydelity.items():
        seance = holder_of(word, pydelity_seances, lambda s: s["text"])
        label = graph_label_for(seance, graph_seances) if seance else "?"
        by_seance[label][1][word] = count
        by_seance[label][2].update(seance["pages"] if seance else [])
    for label, (graph_words, pydelity_words, pages) in by_seance.items():
        yield shared.row(where, label, "words in the text",
                         "only in graph: " + shared.format_words(graph_words),
                         "only in pydelity: " + shared.format_words(pydelity_words), sorted(pages))


def graph_label_for(pydelity_seance, graph_seances):
    """Name a pydelity séance by the graph séance of the same discipline, so both sides share a row."""
    wanted = discipline_of(pydelity_seance["heading"])
    for seance in graph_seances:
        if discipline_of(seance["discipline"]) == wanted:
            return seance["discipline"]
    return pydelity_seance["heading"]


def main():
    graph_path, edition, first_week, last_week, document_path, out_path = sys.argv[1:7]
    graph = shared.load_graph_seances(graph_path, edition, int(first_week), int(last_week))
    # Our graph keeps a séance's printed heading (« Langage L1   Séance 2 ») in its title, apart from its
    # text; put it back so the heading's words are not reported as missing.
    for seances in graph.values():
        for seance in seances:
            heading = seance["discipline"] + (f" Séance {seance['seance_number']}" if seance["seance_number"] else "")
            seance["text"] = heading + "\n" + seance["text"]
    graph_days = {(week, day): (lesson, seances) for (week, lesson, day), seances in graph.items()}
    document_days = load_document_days(document_path)
    rows = []
    for key in sorted(set(graph_days) | set(document_days), key=lambda k: tuple(x or 0 for x in k)):
        week, day = key
        where = f"Semaine {week} · Jour {day}"
        if key not in graph_days or key not in document_days:
            rows.append(shared.row(where, "", "day found by one reading only",
                                   "present" if key in graph_days else "absent",
                                   "present" if key in document_days else "absent", []))
            continue
        lesson, seances = graph_days[key]
        rows.extend(compare_day(f"{where} · Leçon {lesson}", seances, document_days[key], lesson))
    with open(out_path, "w", newline="", encoding="utf-8") as out:
        writer = csv.DictWriter(out, fieldnames=list(shared.row("", "", "", "", "", []).keys()))
        writer.writeheader()
        writer.writerows(rows)
    print(f"{len(graph_days)} days in the graph, {len(document_days)} in pydelity's reading; "
          f"{len(rows)} disagreements → {out_path}")


if __name__ == "__main__":
    main()
