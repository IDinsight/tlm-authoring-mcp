"""Write what each fiche of a review batch is written from: one input file per fiche to produce.

A review batch (build-review-batch.py) lists the séances of the weeks about to be released. Each
needs a fiche — except « Activités pour la maison », which have none. When the batch was built with
--compare-graph, a séance whose two graphs disagree gets a second fiche, written from the other
graph the same way, so the two can be set side by side; a séance on which they agree gets one.

Each input file holds everything the fiche is written from, and nothing else: the séance's place
and pages, its activities and minutes, the standards it is aligned to (with the palier and domain
above them, and whether each was quoted or reconstructed), its text, and the full steps of every
routine it follows, the séance a refer-back names, the pupil's-book pages it cites (with any
hand-checked note on them), and the other book pages of its lesson, which it may use uncited. The writer reads FICHE_FORMAT.md and this file, and returns the fiche's
content; render-fiches.mjs lays it out.

Usage (from backend/):
  python3 -I scripts/audit/fiche/prepare-fiche-inputs.py --batch <batch.json> \\
      --graph <knowledge_graph.json> [--compare-graph <other knowledge_graph.json>] --out <dir>
Writes <dir>/inputs/<fiche>.json and <dir>/fiches.json (the list of fiches to produce).
"""

import argparse
import collections
import importlib.util
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
HOMEWORK = "Activités pour la maison"
EVERY_WEEK = set(range(1, 100))

# The second Langage séance of a day prints no dialogue of its own: « E suit la démarche …, en se
# référant au contenu de la Semaine 13 Jour 2 à la page 189 ». Without that page's séance the writer
# can only fall back on the routine's example dialogue, which belongs to another lesson.
# The guide punctuates the week, day and page every which way (« semaine 2, jour 2, page 37 »,
# « semaine 5 - jour 2 - page 76 », « Semaine 17, page 52 »): any non-word run between them is
# allowed, and the day may be missing. A narrower pattern missed nearly every Wolof refer-back.
CONTENT_ELSEWHERE = re.compile(r"contenu\s*de la semaine\W*(\d+)\W*(?:jour\W*(\d+))?[^.]*?page\W*(\d+)", re.IGNORECASE)
# A Séance 2 can also send the teacher back to the same subject's Séance 1 earlier that day:
# « en se référant au contenu de la séance ci-dessus ». (« au contenu ci-dessus » alone is the
# séance's own text, printed just above the sentence, and needs nothing more.)
CONTENT_ABOVE = re.compile(r"contenu\s*de la séance ci-dessus", re.IGNORECASE)

# The batch builder already knows how to walk a reading graph and match séances across two graphs.
spec = importlib.util.spec_from_file_location("review_batch", HERE.parent / "build-review-batch.py")
review_batch = importlib.util.module_from_spec(spec)
spec.loader.exec_module(review_batch)


class AlignedGraph(review_batch.Graph):
    """A graph that also knows the standards a séance is aligned to, and each standard's parent."""

    def __init__(self, path):
        super().__init__(path)
        raw = json.load(open(path))
        self.aligned_to = collections.defaultdict(list)
        self.parent = {}
        for edge in raw["relationships"]:
            if edge["type"] == "hasEducationalAlignment":
                self.aligned_to[edge["start"]].append(edge["end"])
            elif edge["type"] == "hasChild":
                self.parent[edge["end"]] = edge["start"]

    def standard(self, node_id):
        props = self.props(node_id)
        return {
            "kind": props.get("statementType") or props.get("normalizedStatementType"),
            "text": props.get("description", ""),
            "provenance": (props.get("metadata") or {}).get("provenance"),
        }

    def standards_of(self, activity_id):
        """Each aligned standard, with the chain above it up to (not including) the framework."""
        standards = []
        for standard_id in self.aligned_to[activity_id]:
            above, node_id = [], standard_id
            while node_id in self.parent and self.label(self.parent[node_id]) == "StandardsFrameworkItem":
                node_id = self.parent[node_id]
                above.append(self.standard(node_id))
            standards.append({**self.standard(standard_id), "above": above})
        return standards

    def routines_of_activity(self, activity_id):
        return [
            {
                "name": review_batch.title_line(self.props(routine_id).get("description")),
                "steps": [self.props(step).get("description", "") for step in self.ordered_children(routine_id)],
            }
            for routine_id in self.routines_of[activity_id]
        ]


def seance_index(graph, edition, weeks):
    """(week, day, title, rank among same-titled séances that day) → (lesson, activity id)."""
    index = {}
    for week, lesson, day, day_id in review_batch.days_in_weeks(graph, edition, weeks):
        rank = collections.Counter()
        for activity_id in graph.ordered_children(day_id):
            if graph.label(activity_id) != "Activity":
                continue
            title = review_batch.comparable(graph.props(activity_id).get("description"))
            rank[title] += 1
            index[(week, day, title, rank[title])] = (lesson, activity_id)
    return index


def seances_by_page(graph, edition):
    """page → [(week, day, activity id)] for every séance of the edition, in printed order."""
    on_page = collections.defaultdict(list)
    for week, _lesson, day, day_id in review_batch.days_in_weeks(graph, edition, EVERY_WEEK):
        for activity_id in graph.ordered_children(day_id):
            if graph.label(activity_id) != "Activity":
                continue
            for page in review_batch.guide_place(graph.props(activity_id).get("metadata"))[1]:
                on_page[page].append((week, day, activity_id))
    return on_page


def seances_above(graph, edition):
    """séance → (week, day, the latest earlier séance of the same subject that day), where one exists."""
    above = {}
    for week, _lesson, day, day_id in review_batch.days_in_weeks(graph, edition, EVERY_WEEK):
        latest_of_subject = {}
        for activity_id in graph.ordered_children(day_id):
            if graph.label(activity_id) != "Activity":
                continue
            subject = (graph.props(activity_id).get("metadata") or {}).get("discipline")
            if subject in latest_of_subject:
                above[activity_id] = (week, day, latest_of_subject[subject])
            latest_of_subject[subject] = activity_id
    return above


# A séance of the pupil's book (« Outil de l'élève, Tome 1, p. 10 ») hangs under the séance that
# cites it, read from the book page by page (scripts/pupil-book). The writer needs it to name what
# the pupils actually see — the alphabet sits under a coq, not a mouton — and the judge to check it.
PUPIL_BOOK = "read-from-pupil-book"


def pupil_book_pages(graph, activity_id):
    """The pupil's-book pages the séance cites, each as the text read off the page."""
    pages = []
    for child in graph.ordered_children(activity_id):
        props = graph.props(child)
        if graph.label(child) == "Material" and (props.get("metadata") or {}).get("provenance") == PUPIL_BOOK:
            pages.append({"page": props.get("description", ""), "content": props.get("content") or ""})
    return pages


def book_pages(graph, course_id, tome):
    """Every page read off the pupil's book of this edition's tome, in page order, as (printed, props)."""
    book = []
    for child in graph.ordered_children(course_id):
        props = graph.props(child)
        printed = (props.get("metadata") or {}).get("pupilBook")
        if graph.label(child) == "Material" and printed and printed.get("tome") == tome:
            book.append((printed, props))
    return sorted(book, key=lambda entry: entry[0]["page"])


def page_entry(props):
    return {"page": props.get("description", ""), "content": props.get("content") or ""}


def lesson_pages(book, week, lesson, cited):
    """The pupil's-book pages of the séance's lesson that it does not cite. The book prints the week
    and lesson on a lesson's first page only; the pages after it, up to the next one so headed, are
    the rest of that lesson. A séance often uses them without naming a page: the Graphisme séance of
    week 2, lesson 4 names none, yet its tracing is the « main qui écrit » box on p. 20."""
    pages, inside = [], False
    for printed, props in book:
        if printed.get("pageKind") != "lecon":
            inside = False
        elif printed.get("week") is not None:
            inside = (printed["week"], printed.get("lesson")) == (week, lesson)
        if inside and props.get("description") not in cited:
            pages.append(page_entry(props))
    return pages


# A séance that teaches the book itself: its cover, its first page, turning to a page, its last page.
ABOUT_THE_BOOK = re.compile(r"monde de l.écrit|première page|dernière page|couverture|aller à une page", re.IGNORECASE)


def book_frame(book, about_the_book):
    """The cover for every séance, since a fiche names the book it uses and the cover is where its
    title is printed. A séance about the book itself also gets the pages before the first lesson and
    the last printed page, which it has the pupils find."""
    cover = [page_entry(props) for printed, props in book if printed.get("pageKind") == "couverture"]
    if not about_the_book:
        return cover
    printed_pages = [(printed, props) for printed, props in book if printed.get("pageKind") != "vierge"]
    first_lesson = next((i for i, (printed, _) in enumerate(printed_pages) if printed.get("pageKind") == "lecon"), 0)
    opening = [page_entry(props) for printed, props in printed_pages[:first_lesson] if printed.get("pageKind") != "couverture"]
    last = [page_entry(printed_pages[-1][1])] if printed_pages else []
    return cover + opening + last


def book_checks(metadata):
    """What a person checked by hand on the pupil's book for this séance, where the guide and the
    book disagree (metadata.bookCheck): these notes outrank the guide's own wording."""
    return [{"page": f"Tome {c.get('tome')}, p. {c.get('page')}", "note": c.get("note", "")} for c in metadata.get("bookCheck") or []]


def referenced_entry(graph, week, day, target):
    props = graph.props(target)
    return {"week": week, "day": day, "pages": review_batch.guide_place(props.get("metadata"))[1],
            "title": props.get("description", ""), "text": props.get("content") or ""}


def referenced_seances(graph, on_page, above, activity_id, text):
    """The séances a séance sends the teacher to, found by PAGE: the week and day it names are
    sometimes misprinted (« Semaine 12 Jour 4 à la page 194 » is week 13), and that is said."""
    title = review_batch.comparable(graph.props(activity_id).get("description"))
    found = []
    for named_week, named_day, page in CONTENT_ELSEWHERE.findall(text):
        candidates = [c for c in on_page.get(int(page), []) if c[2] != activity_id]
        # Only a séance of the same kind: where a reading merged the two, the séance already holds it.
        same_kind = [c for c in candidates if review_batch.comparable(graph.props(c[2]).get("description")) == title]
        if not same_kind:
            continue
        week, day, target = same_kind[0]
        entry = referenced_entry(graph, week, day, target)
        named = f"Semaine {named_week}" + (f" Jour {named_day}" if named_day else "")
        if int(named_week) != week or (named_day and int(named_day) != day):
            entry["note"] = f"le guide écrit {named}, mais la page {page} est celle de la Semaine {week} Jour {day}"
        found.append(entry)
    if CONTENT_ABOVE.search(text) and activity_id in above:
        found.append(referenced_entry(graph, *above[activity_id]))
    return found


def fiche_input(graph, course_id, edition, place, activity_id, number, on_page, above):
    week, lesson, day = place
    props = graph.props(activity_id)
    metadata = props.get("metadata") or {}
    activities = metadata.get("activities") or []
    tome, pages = review_batch.guide_place(metadata)
    course_name = graph.props(course_id).get("description", "")
    cited = pupil_book_pages(graph, activity_id)
    book = book_pages(graph, course_id, tome)
    return {
        "number": number,
        "header": {
            "course": course_name, "edition": edition, "week": week, "lesson": lesson, "day": day,
            "tome": tome, "pages": pages,
        },
        "discipline": metadata.get("discipline") or "",
        "title": props.get("description", ""),
        "seance": metadata.get("seance"),
        # A séance the guide gives no language (Graphisme, mostly) is taught in the national language:
        # a reviewer settled it, and the writer and judge had been asking it fiche after fiche.
        "language": metadata.get("language") or "L1",
        "activities": [{"number": a.get("number"), "title": a.get("title") or "", "minutes": a.get("minutes")} for a in activities],
        "minutes": sum(a.get("minutes") or 0 for a in activities) or None,
        "standards": graph.standards_of(activity_id),
        "text": props.get("content") or "",
        "routines": graph.routines_of_activity(activity_id),
        "referenced": referenced_seances(graph, on_page, above, activity_id, props.get("content") or ""),
        "pupilBook": cited,
        "lessonPages": lesson_pages(book, week, lesson, {page["page"] for page in cited}),
        "bookFrame": book_frame(book, ABOUT_THE_BOOK.search(f"{props.get('description', '')} {props.get('content') or ''}")),
        "bookChecks": book_checks(metadata),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--batch", required=True)
    parser.add_argument("--graph", required=True)
    parser.add_argument("--compare-graph")
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    batch = json.load(open(args.batch))
    edition, weeks = batch["edition"], review_batch.week_range(batch["weeks"])
    graphs = {"ours": AlignedGraph(args.graph)}
    if args.compare_graph:
        graphs["pydelity"] = AlignedGraph(args.compare_graph)
    indexes = {name: seance_index(graph, edition, weeks) for name, graph in graphs.items()}
    pages = {name: seances_by_page(graph, edition) for name, graph in graphs.items()}
    above = {name: seances_above(graph, edition) for name, graph in graphs.items()}
    courses = {name: graph.course(edition) for name, graph in graphs.items()}

    out = pathlib.Path(args.out)
    (out / "inputs").mkdir(parents=True, exist_ok=True)
    fiches, rank, number = [], collections.Counter(), 0
    for seance in batch["seances"]:
        week, day = (review_batch.number_in(part) for part in seance["where"].split(" · ")[:2])
        title = review_batch.comparable(graphs["ours"].props(seance["node"]).get("description"))
        rank[(week, day, title)] += 1
        key = (week, day, title, rank[(week, day, title)])
        if seance["heading"].startswith(HOMEWORK):
            continue
        number += 1
        # A second fiche only where the graphs disagree: where they agree, it would differ by wording alone.
        wanted = ["ours"] + (["pydelity"] if seance.get("graphs", {}).get("status") in ("differs", "reordered") else [])
        for name in wanted:
            found = indexes[name].get(key)
            if not found:
                continue
            lesson, activity_id = found
            fiche_id = f"{seance['id']}-{name}"
            data = fiche_input(graphs[name], courses[name], edition, (week, lesson, day), activity_id, number, pages[name], above[name])
            (out / "inputs" / f"{fiche_id}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1))
            fiches.append({"fiche": fiche_id, "seance": seance["id"], "graph": name, "heading": seance["heading"]})

    (out / "fiches.json").write_text(json.dumps(fiches, ensure_ascii=False, indent=1))
    by_graph = collections.Counter(f["graph"] for f in fiches)
    print(f"{len(fiches)} fiches to write: " + ", ".join(f"{n} from {g}" for g, n in by_graph.items()))


if __name__ == "__main__":
    main()
