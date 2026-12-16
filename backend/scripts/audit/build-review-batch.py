"""Build a batch for the review tool: the weeks about to be released, laid out for a person to check.

The review tool (scripts/audit/review-tool/) puts the guide's pages beside what a fiche is built
from and asks a person to check it. A batch holds three kinds of item for the weeks it covers:

  days       one per school day: the séances the graph holds, to check against the pages
             (a séance missing from the graph gets no fiche, so only this check can see it)
  routines   each routine those séances use, once, step by step, against the pages that print it
  seances    one per séance: heading, durations, language, routine and full text — later its fiche

Every text is split into segments, and a word the guide's own text layer (pdftotext) does not
print on those pages is marked, so the person reads hardest where the machine has a doubt.

With --pydelity, each séance and routine also carries pydelity's reading of the same pages (a
domain.json on the lesson_day → session schema), so the person can switch between the two: where
they differ, one of them misread the page. pydelity keeps a table's columns apart, which our
converter does not always do.

With --compare-graph, each séance and routine is also compared with the same séance or routine
in a second graph of the same guide (the one built from pydelity's reading): heading, durations,
routines and text. Where the two differ, the item says so and carries a word-by-word difference, so
the person sees exactly what the two readings disagree on — and that séance needs a fiche from each.

Writes, under --out:
  <batch-id>/batch.json, <batch-id>/pages/t<tome>-<page>.jpg, and index.json (the list of batches)

Usage (from backend/):
  python3 -I scripts/audit/build-review-batch.py --batch-id ci-reading-pulaar-w12-13 \\
      --title "CI reading Pulaar, weeks 12–13" --graph <knowledge_graph.json> --edition Pulaar \\
      --tome1 <Tome1.pdf> [--tome2 <Tome2.pdf>] --weeks 12-13 --out <dir>/batches \
      [--pydelity <domain.json> --pydelity-tome 1] [--compare-graph <other knowledge_graph.json>]
"""

import argparse
import collections
import datetime
import difflib
import json
import pathlib
import re
import subprocess
import unicodedata

WORD = re.compile(r"\w+(?:['’]\w+)*")
ROUTINE_SENTENCE = re.compile(r"suit la démarche (?:pour|de|du|des) [^.\n]*", re.IGNORECASE)


# ---------- reading the graph ----------

class Graph:
    def __init__(self, path):
        raw = json.load(open(path))
        self.nodes = {node["id"]: node for node in raw["nodes"]}
        self.children = collections.defaultdict(list)
        self.routines_of = collections.defaultdict(list)
        for edge in raw["relationships"]:
            if edge["type"] == "hasPart":
                self.children[edge["start"]].append(edge["end"])
            elif edge["type"] == "usesRoutine":
                self.routines_of[edge["start"]].append(edge["end"])

    def props(self, node_id):
        return self.nodes[node_id]["properties"]

    def label(self, node_id):
        return self.nodes[node_id]["labels"][0]

    def ordered_children(self, node_id):
        return sorted(self.children[node_id], key=lambda child: self.props(child).get("position", 0))

    def course(self, edition):
        return next(
            node_id for node_id, node in self.nodes.items()
            if node["labels"] == ["Course"] and f"({edition})" in node["properties"].get("description", "")
        )


def number_in(text):
    found = re.search(r"\d+", text or "")
    return int(found.group()) if found else None


def guide_place(metadata):
    """(tome, pages) where the guide prints a node: pages are the PDF's own, counted from 1.

    Graphs from our PDF converter keep them in metadata.tome and metadata.pages. Graphs built from
    pydelity's reading keep them in metadata.source, as page INDEXES counted from 0 — the séance on
    PDF page 6 says 5 — so they are moved up by one. In every CI and CP reading guide that is also
    the number printed in the page's footer (source.printedPages), which the guide's « voir page N »
    refers to.
    """
    source = (metadata or {}).get("source") or {}
    if source.get("pages"):
        return source.get("tome", 1), [index + 1 for index in source["pages"]]
    return (metadata or {}).get("tome", 1), (metadata or {}).get("pages", [])


def title_line(text):
    return (text or "").split("\n")[0].strip()


def days_in_weeks(graph, edition, weeks):
    """Yield (week, lesson, day, day_node_id) in printed order, for the weeks asked."""
    course = graph.course(edition)
    for week_id in graph.ordered_children(course):
        week = graph.props(week_id)
        if week.get("groupName") != "Semaine" or week.get("position") not in weeks:
            continue
        for lesson_id in graph.ordered_children(week_id):
            lesson = number_in(graph.props(lesson_id).get("description"))
            # A day is a Lesson node; an integration week holds Assessments instead, never reviewed here.
            for day_id in graph.ordered_children(lesson_id):
                if graph.label(day_id) == "Lesson":
                    yield week["position"], lesson, number_in(graph.props(day_id).get("description")), day_id


# ---------- the guide's own text, to mark doubtful words ----------

def normalized_word(word):
    return unicodedata.normalize("NFC", word).replace("’", "'").lower()


class GuideText:
    """The words pdftotext reads on each page, per tome — a reader independent of the converter."""

    def __init__(self, pdfs):
        self.pdfs = pdfs
        self.cache = {}

    def words_on(self, tome, pages):
        words = set()
        for page in pages:
            if (tome, page) not in self.cache:
                text = subprocess.run(
                    ["pdftotext", "-f", str(page), "-l", str(page), "-layout", str(self.pdfs[tome]), "-"],
                    capture_output=True, text=True, check=True,
                ).stdout
                self.cache[(tome, page)] = {normalized_word(w) for w in WORD.findall(unicodedata.normalize("NFC", text))}
            words |= self.cache[(tome, page)]
        return words

    def segments(self, text, tome, pages):
        """[[text, marked], …]: marked runs hold a word not printed on these pages."""
        page_words = self.words_on(tome, pages)
        segments, cursor = [], 0
        for match in WORD.finditer(text):
            if normalized_word(match.group()) in page_words or match.group().isdigit():
                continue
            segments.append([text[cursor:match.start()], False])
            segments.append([match.group(), True])
            cursor = match.end()
        segments.append([text[cursor:], False])
        return [segment for segment in segments if segment[0]]


def marked_count(segments):
    return sum(1 for _, marked in segments if marked)


def page_keys(tome, pages):
    return [f"t{tome}-{page:03d}" for page in pages]


# ---------- pydelity's reading, to show beside ours ----------

def without_empty(value):
    """Drop nulls, empty lists and model-written picture descriptions: only what the page prints."""
    if isinstance(value, dict):
        kept = {key: without_empty(child) for key, child in value.items() if key not in ("description", "logo_description")}
        return {key: child for key, child in kept.items() if child not in (None, "", [], {})}
    if isinstance(value, list):
        return [child for child in (without_empty(item) for item in value) if child not in (None, "", [], {})]
    return value


def discipline_key(heading):
    """« Lecture L1 : Compréhension… · Séance 2 » → ("lecture l1", 2): enough to pair two readings of a day."""
    plain = unicodedata.normalize("NFD", re.sub(r"['’]", "", heading or "")).encode("ascii", "ignore").decode().lower()
    seance = re.search(r"seance\s*(\d+)", plain)
    words = re.findall(r"[a-z]+\d*|l[12]", re.sub(r"\(suite\)|seance\s*\d+", " ", plain))
    return " ".join(words[:2]), int(seance.group(1)) if seance else None


class PydelityReading:
    """pydelity's domain.json for one tome: its sessions per (week, day), and the pages each part cites."""

    def __init__(self, path, tome):
        domain = json.load(open(path))
        self.tome = tome
        self.pages = collections.defaultdict(set)
        for entry in domain["strings"] + domain["objects"]:
            cited = {page + 1 for citation in entry.get("citations") or [] for page in citation["pages"]}
            pointer = entry.get("pointer") or ""
            # Every ancestor of a cited string is on that page too.
            while pointer:
                self.pages[pointer] |= cited
                pointer = pointer.rsplit("/", 1)[0]
        self.days = {}
        for index, lesson_day in enumerate(domain["value"]["lesson_days"]):
            sessions = [(f"/lesson_days/{index}/sessions/{n}", session) for n, session in enumerate(lesson_day["sessions"])]
            home = lesson_day.get("home_activities")
            if home:
                home = {"subject": home.get("heading") or "Activités pour la maison", **home}
                sessions.append((f"/lesson_days/{index}/home_activities", home))
            self.days[(number_in(lesson_day["week"]), number_in(lesson_day["day"]))] = sessions

    def heading(self, session):
        return " · ".join(part for part in (session.get("subject"), session.get("session_badge")) if part)

    def sessions_for(self, week, day, our_headings):
        """pydelity's session for each of our séances, paired in order on discipline and séance number."""
        theirs = self.days.get((week, day), [])
        paired, cursor = [], 0
        for heading in our_headings:
            key = discipline_key(heading)
            found = next((i for i in range(cursor, len(theirs))
                          if discipline_key(self.heading(theirs[i][1]))[0] == key[0]
                          and key[1] in (None, discipline_key(self.heading(theirs[i][1]))[1])), None)
            if found is None:
                paired.append(None)
                continue
            paired.append(without_empty(theirs[found][1]))
            cursor = found + 1
        return paired, [self.heading(session) for _, session in theirs]

    def activities_on(self, tome, pages):
        """Every pydelity activity printed on these pages, each with the day and séance it sits in."""
        if tome != self.tome:
            return None
        found = []
        for (week, day), sessions in self.days.items():
            for pointer, session in sessions:
                for n, activity in enumerate(session.get("activities") or []):
                    if self.pages[f"{pointer}/activities/{n}"] & set(pages):
                        found.append({"where": f"Semaine {week} · Jour {day} · {self.heading(session)}",
                                      "activity": without_empty(activity)})
        return found


# ---------- the three kinds of item ----------

def build_items(graph, guide, edition, weeks, pydelity=None):
    days, seances, routine_use = [], [], collections.Counter()
    for week, lesson, day, day_id in days_in_weeks(graph, edition, weeks):
        where = f"Semaine {week} · Jour {day} · Leçon {lesson}"
        listed = []
        for activity_id in graph.ordered_children(day_id):
            if graph.label(activity_id) != "Activity":
                continue
            props = graph.props(activity_id)
            metadata = props.get("metadata", {})
            tome, pages = guide_place(metadata)
            heading = props.get("description", "")
            if metadata.get("seance"):
                heading += f" · Séance {metadata['seance']}"
            routine_ids = graph.routines_of[activity_id]
            routine_use.update(routine_ids)
            text = props.get("content") or ""
            segments = guide.segments(text, tome, pages)
            seance_id = f"s{len(seances) + 1:03d}"
            listed.append({"id": seance_id, "heading": heading, "pages": page_keys(tome, pages)})
            seances.append({
                "id": seance_id,
                "node": activity_id,
                "where": where,
                "heading": heading,
                "language": metadata.get("language") or "",
                "activities": metadata.get("activities", []),
                "routines": [{"node": rid, "name": title_line(graph.props(rid).get("description"))} for rid in routine_ids],
                "routineSentences": ROUTINE_SENTENCE.findall(text),
                "segments": segments,
                "marked": marked_count(segments),
                "pages": page_keys(tome, pages),
                "fiche": None,
            })
        day_pages = sorted({page for seance in listed for page in seance["pages"]})
        day_item = {"id": f"d{len(days) + 1:03d}", "where": where, "pages": day_pages, "seances": listed}
        if pydelity:
            paired, their_headings = pydelity.sessions_for(week, day, [s["heading"] for s in listed])
            for seance, theirs in zip(seances[-len(listed):], paired):
                seance["pydelity"] = theirs
            day_item["pydelity"] = their_headings
        days.append(day_item)

    routines = []
    for routine_id, used_by in routine_use.most_common():
        props = graph.props(routine_id)
        metadata = props.get("metadata", {})
        tome, pages = guide_place(metadata)
        steps = []
        for step_id in graph.ordered_children(routine_id):
            step = graph.props(step_id)
            step_pages = guide_place(step.get("metadata"))[1] or pages
            segments = guide.segments(step.get("description", ""), tome, step_pages)
            steps.append({"segments": segments, "marked": marked_count(segments)})
        routines.append({
            "id": f"r{len(routines) + 1:03d}",
            "node": routine_id,
            "name": title_line(props.get("description")),
            "usedBy": used_by,
            "pages": page_keys(tome, pages),
            "steps": steps,
            "pydelity": pydelity.activities_on(tome, pages) if pydelity else None,
        })
    return days, routines, seances


# ---------- comparing with a second graph of the same guide ----------

# Equal words kept around a change, so a difference reads in context without the whole séance.
CONTEXT_WORDS = 8


# Words, and the symbols the guide teaches with (★ ▲ ● ♥ ■ mark a row to read): punctuation and
# layout are left out, since the two graphs write a label's colon or a line break differently.
COMPARED_TOKEN = re.compile(r"\w+(?:'\w+)*|[^\w\s.,;:!?()«»\"'/\-–—…]")


def tokens(text):
    return COMPARED_TOKEN.findall(unicodedata.normalize("NFC", text or "").replace("’", "'"))


def comparable(text):
    return " ".join(tokens(text))


def word_difference(ours, theirs):
    """[op, text] runs: "eq" both, "del" only ours, "ins" only theirs, "gap" a count of equal words left out."""
    our_words, their_words = tokens(ours), tokens(theirs)
    runs = []
    for op, a1, a2, b1, b2 in difflib.SequenceMatcher(None, our_words, their_words, autojunk=False).get_opcodes():
        if op == "equal":
            same = our_words[a1:a2]
            if len(same) > 2 * CONTEXT_WORDS + 4:
                head = [] if not runs else same[:CONTEXT_WORDS]
                tail = same[-CONTEXT_WORDS:] if a2 < len(our_words) or b2 < len(their_words) else []
                if head:
                    runs.append(["eq", " ".join(head)])
                runs.append(["gap", str(len(same) - len(head) - len(tail))])
                if tail:
                    runs.append(["eq", " ".join(tail)])
            else:
                runs.append(["eq", " ".join(same)])
            continue
        if a2 > a1:
            runs.append(["del", " ".join(our_words[a1:a2])])
        if b2 > b1:
            runs.append(["ins", " ".join(their_words[b1:b2])])
    return runs


def seance_input(graph, activity_id):
    """What a fiche is built from: the parts a reviewer compares across the two graphs."""
    props = graph.props(activity_id)
    metadata = props.get("metadata", {})
    return {
        "heading": comparable(props.get("description")),
        "durations": " · ".join(f"{a.get('title') or 'Activité'} {a.get('minutes')} min" for a in metadata.get("activities", [])),
        "routines": " · ".join(sorted(title_line(graph.props(r).get("description")) for r in graph.routines_of[activity_id])),
        "text": props.get("content") or "",
    }


def routine_input(graph, routine_id):
    steps = [graph.props(step).get("description", "") for step in graph.ordered_children(routine_id)]
    return {"steps": str(len(steps)), "text": "\n\n".join(steps)}


def tokens_apart(ours, theirs):
    """The words and symbols one text holds and the other does not, counted (a word twice in one, once in the other, counts once)."""
    our_count, their_count = collections.Counter(tokens(ours)), collections.Counter(tokens(theirs))
    listed = lambda counter: sorted(counter.elements(), key=str.lower)
    return listed(our_count - their_count), listed(their_count - our_count)


def mark_moves(runs):
    """A run deleted on one side and inserted, word for word, on the other was moved, not changed."""
    deleted = {text for op, text in runs if op == "del"}
    inserted = {text for op, text in runs if op == "ins"}
    return [["mov" if (op == "del" and text in inserted) or (op == "ins" and text in deleted) else op, text]
            for op, text in runs]


def compare_inputs(ours, theirs):
    """{"status": "same" | "reordered" | "differs" | "missing", "differs": [aspects], "diff": {aspect: runs},
    "onlyOurs"/"onlyTheirs": the words and symbols one graph holds and the other does not}.
    "reordered": the same words in another order — which matters where a table's columns were interleaved."""
    if theirs is None:
        return {"status": "missing"}
    differing = [aspect for aspect in ours if comparable(ours[aspect]) != comparable(theirs[aspect])]
    if not differing:
        return {"status": "same"}
    only_ours, only_theirs = [], []
    for aspect in differing:
        mine, other = tokens_apart(ours[aspect], theirs[aspect])
        only_ours += mine
        only_theirs += other
    return {"status": "differs" if only_ours or only_theirs else "reordered", "differs": differing,
            "onlyOurs": only_ours, "onlyTheirs": only_theirs,
            "diff": {aspect: mark_moves(word_difference(ours[aspect], theirs[aspect])) for aspect in differing}}


class OtherGraph:
    """The second graph, indexed the way the first is walked: séances by day, title and rank; routines by name."""

    def __init__(self, path, edition, weeks):
        self.graph = Graph(path)
        self.seances = {}
        for week, _, day, day_id in days_in_weeks(self.graph, edition, weeks):
            rank = collections.Counter()
            for activity_id in self.graph.ordered_children(day_id):
                if self.graph.label(activity_id) != "Activity":
                    continue
                title = comparable(self.graph.props(activity_id).get("description"))
                rank[title] += 1
                self.seances[(week, day, title, rank[title])] = activity_id
        self.routines = {
            title_line(node["properties"].get("description")): node_id
            for node_id, node in self.graph.nodes.items()
            if node["labels"] == ["InstructionalRoutine"] and self.graph.children[node_id]
        }

    def seance(self, key):
        found = self.seances.get(key)
        return seance_input(self.graph, found) if found else None

    def routine(self, name):
        found = self.routines.get(name)
        return routine_input(self.graph, found) if found else None


def compare_with(other, graph, days, routines, seances):
    rank = collections.Counter()
    for seance in seances:
        week, day = (number_in(part) for part in seance["where"].split(" · ")[:2])
        title = comparable(graph.props(seance["node"]).get("description"))
        rank[(week, day, title)] += 1
        seance["graphs"] = compare_inputs(seance_input(graph, seance["node"]), other.seance((week, day, title, rank[(week, day, title)])))
    for routine in routines:
        routine["graphs"] = compare_inputs(routine_input(graph, routine["node"]), other.routine(routine["name"]))


# ---------- pages and files ----------

def render_pages(pdfs, keys, out_dir):
    """One JPEG per guide page, at a resolution a screen reads comfortably."""
    out_dir.mkdir(parents=True, exist_ok=True)
    for key in sorted(keys):
        target = out_dir / f"{key}.jpg"
        if target.exists():
            continue
        tome, page = int(key[1]), int(key.split("-")[1])
        prefix = out_dir / f"tmp-{key}"
        subprocess.run(
            ["pdftoppm", "-f", str(page), "-l", str(page), "-r", "110", "-jpeg", "-jpegopt", "quality=72",
             "-singlefile", str(pdfs[tome]), str(prefix)],
            check=True,
        )
        prefix.with_suffix(".jpg").rename(target)


def update_index(batches_dir, entry):
    index_path = batches_dir / "index.json"
    index = json.loads(index_path.read_text()) if index_path.exists() else {"batches": []}
    index["batches"] = [batch for batch in index["batches"] if batch["id"] != entry["id"]] + [entry]
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1))


def week_range(text):
    first, _, last = text.partition("-")
    return set(range(int(first), int(last or first) + 1))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--batch-id", required=True)
    parser.add_argument("--title", required=True)
    parser.add_argument("--graph", required=True)
    parser.add_argument("--edition", required=True)
    parser.add_argument("--tome1", required=True)
    parser.add_argument("--tome2")
    parser.add_argument("--weeks", required=True, help="e.g. 12-13")
    parser.add_argument("--out", required=True, help="the batches/ folder of the review tool's files")
    parser.add_argument("--pydelity", help="pydelity's domain.json for the same guide, to show beside the graph")
    parser.add_argument("--pydelity-tome", type=int, default=1, help="the tome that domain.json reads")
    parser.add_argument("--compare-graph", help="a second graph of the same guide (from pydelity's reading), to show where the two differ")
    args = parser.parse_args()

    pdfs = {1: args.tome1, 2: args.tome2}
    graph = Graph(args.graph)
    pydelity = PydelityReading(args.pydelity, args.pydelity_tome) if args.pydelity else None
    days, routines, seances = build_items(graph, GuideText(pdfs), args.edition, week_range(args.weeks), pydelity)
    if args.compare_graph:
        compare_with(OtherGraph(args.compare_graph, args.edition, week_range(args.weeks)), graph, days, routines, seances)

    batch_dir = pathlib.Path(args.out) / args.batch_id
    keys = {key for item in days + routines + seances for key in item["pages"]}
    render_pages(pdfs, keys, batch_dir / "pages")

    batch = {
        "id": args.batch_id,
        "title": args.title,
        "edition": args.edition,
        "weeks": args.weeks,
        "built": datetime.date.today().isoformat(),
        "graph": pathlib.Path(args.graph).name,
        "compareGraph": pathlib.Path(args.compare_graph).parent.name if args.compare_graph else None,
        "days": days,
        "routines": routines,
        "seances": seances,
    }
    batch_dir.mkdir(parents=True, exist_ok=True)
    (batch_dir / "batch.json").write_text(json.dumps(batch, ensure_ascii=False, indent=1))
    update_index(pathlib.Path(args.out), {"id": args.batch_id, "title": args.title, "built": batch["built"]})

    if pydelity:
        paired = sum(1 for seance in seances if seance.get("pydelity"))
        print(f"pydelity: {paired}/{len(seances)} séances paired")
    if args.compare_graph:
        for kind, items in (("séances", seances), ("routines", routines)):
            counts = collections.Counter(item["graphs"]["status"] for item in items)
            print(f"graphs, {kind}: " + ", ".join(f"{n} {status}" for status, n in sorted(counts.items())))
    marked = sum(item["marked"] for item in seances)
    print(f"{args.batch_id}: {len(days)} days, {len(routines)} routines, {len(seances)} séances "
          f"({marked} words marked), {len(keys)} pages")


if __name__ == "__main__":
    main()
