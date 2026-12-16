"""Write what each fiche of a review batch is written from: one input file per fiche to produce.

A review batch (build-review-batch.py) lists the séances of the weeks about to be released. Each
needs a fiche — except « Activités pour la maison », which have none. When the batch was built with
--compare-graph, a séance whose two graphs disagree gets a second fiche, written from the other
graph the same way, so the two can be set side by side; a séance on which they agree gets one.

Each input file holds everything the fiche is written from, and nothing else: the séance's place
and pages, its activities and minutes, the standards it is aligned to (with the palier and domain
above them, and whether each was quoted or reconstructed), its text, and the full steps of every
routine it follows. The writer reads FICHE_FORMAT.md and this file, and returns the fiche's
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
CONTENT_ELSEWHERE = re.compile(r"contenu\s*de la semaine (\d+)\s+jour (\d+)[^.]*?page (\d+)", re.IGNORECASE)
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
        if (int(named_week), int(named_day)) != (week, day):
            entry["note"] = f"le guide écrit Semaine {named_week} Jour {named_day}, mais la page {page} est celle de la Semaine {week} Jour {day}"
        found.append(entry)
    if CONTENT_ABOVE.search(text) and activity_id in above:
        found.append(referenced_entry(graph, *above[activity_id]))
    return found


def fiche_input(graph, course_name, edition, place, activity_id, number, on_page, above):
    week, lesson, day = place
    props = graph.props(activity_id)
    metadata = props.get("metadata") or {}
    activities = metadata.get("activities") or []
    tome, pages = review_batch.guide_place(metadata)
    return {
        "number": number,
        "header": {
            "course": course_name, "edition": edition, "week": week, "lesson": lesson, "day": day,
            "tome": tome, "pages": pages,
        },
        "discipline": metadata.get("discipline") or "",
        "title": props.get("description", ""),
        "seance": metadata.get("seance"),
        "language": metadata.get("language") or "",
        "activities": [{"number": a.get("number"), "title": a.get("title") or "", "minutes": a.get("minutes")} for a in activities],
        "minutes": sum(a.get("minutes") or 0 for a in activities) or None,
        "standards": graph.standards_of(activity_id),
        "text": props.get("content") or "",
        "routines": graph.routines_of_activity(activity_id),
        "referenced": referenced_seances(graph, on_page, above, activity_id, props.get("content") or ""),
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
    courses = {name: graph.props(graph.course(edition)).get("description", "") for name, graph in graphs.items()}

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
