"""Write what each fiche of a review batch is written from: one input file per fiche to produce.

A review batch (build-review-batch.py) lists the séances of the weeks about to be released. Each
needs a fiche — except « Activités pour la maison », which have none. When the batch was built with
--compare-graph, a séance whose two graphs disagree gets a second fiche, written from the other
graph the same way, so the two can be set side by side; a séance on which they agree gets one.

Each input file holds everything the fiche is written from, and nothing else: the séance's place
and pages, its activities and minutes, the standards it is aligned to (with the palier and domain
above them, and whether each was quoted or reconstructed), its text, and the full steps of every
routine it follows, the séance a refer-back names, the earlier séance of its kind whose method an
activity with none of its own borrows, the pupil's-book pages it cites (with any
hand-checked note on them), and the other book pages of its lesson, which it may use uncited. The writer reads FICHE_FORMAT.md and this file, and returns the fiche's
content; render-fiches.mjs lays it out.

Each input also carries what the free checks after writing read (judge/fiche-checks.mjs): the words
only its methods' examples print (`exampleOnly`), and what each book page holds (`pageFacts`).

An activity with no conduct of its own borrows only the same activity written out earlier. Any other
is listed in <dir>/no-conduct.json, with the earlier séance that could lend its method, for a
reviewer to decide once per kind of activity in conduct-decisions.json (borrow it, propose a
conduct, or leave the « [le guide ne précise pas …] » line).

Usage (from backend/):
  python3 -I scripts/audit/fiche/prepare-fiche-inputs.py --batch <batch.json> \\
      --graph <knowledge_graph.json> [--compare-graph <other knowledge_graph.json>] --out <dir> \\
      [--decisions conduct-decisions.json]
Writes <dir>/inputs/<fiche>.json, <dir>/fiches.json (the list of fiches to produce) and
<dir>/no-conduct.json.
"""

import argparse
import collections
import importlib.util
import json
import pathlib
import re
import unicodedata

HERE = pathlib.Path(__file__).resolve().parent
HOMEWORK = "Activités pour la maison"
EVERY_WEEK = set(range(1, 100))

# The second Langage séance of a day prints no dialogue of its own: « E suit la démarche …, en se
# référant au contenu de la Semaine 13 Jour 2 à la page 189 ». Without that page's séance the writer
# can only fall back on the routine's example dialogue, which belongs to another lesson.
# The guide punctuates the week, day and page every which way (« semaine 2, jour 2, page 37 »,
# « semaine 5 - jour 2 - page 76 », « Semaine 17, page 52 »): any non-word run between them is
# allowed, and the day may be missing. A narrower pattern missed nearly every Wolof refer-back.
# The guide also writes « contenu en langage de la Semaine 3, jour 2, p. 41 » and, once or twice,
# drops the word « Semaine » (« contenu de la 16 Jour 1 à la page 35 »).
CONTENT_ELSEWHERE = re.compile(
    r"contenu\s*(?:en \w+\s*)?de la (?:semaine\W*)?(\d+)\W*(?:jour\W*(\d+))?[^.]*?(?:page|p\.)\W*(\d+)", re.IGNORECASE)
# A Séance 2 can also send the teacher back to the same subject's Séance 1 earlier that day:
# « en se référant au contenu de la séance ci-dessus », « … de la séance précédente », « … de la
# première séance ». (« au contenu ci-dessus » alone is the séance's own text, printed just above
# the sentence, and needs nothing more.)
CONTENT_ABOVE = re.compile(r"contenu\s*de la (?:séance ci-dessus|séance précédente)", re.IGNORECASE)
CONTENT_FIRST = re.compile(r"contenu\s*de la première séance", re.IGNORECASE)
# « Langage L1 » and « Langage L2 » are the same kind of séance in two languages.
LANGUAGE_NUMBER = re.compile(r"\s*\bL[12]\b")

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
    """Where each séance of the edition sits: (tome, page) → [(week, day, activity id)] and
    (week, day) → [(week, day, activity id)], both in printed order.

    Keyed by TOME as well as page: each tome numbers its pages from 1, and a week 21 séance sending
    the teacher to « page 111 » means tome 2's page 111 — tome 1's is week 7.
    """
    on_page, on_day = collections.defaultdict(list), collections.defaultdict(list)
    for week, _lesson, day, day_id in review_batch.days_in_weeks(graph, edition, EVERY_WEEK):
        for activity_id in graph.ordered_children(day_id):
            if graph.label(activity_id) != "Activity":
                continue
            on_day[(week, day)].append((week, day, activity_id))
            tome, pages = review_batch.guide_place(graph.props(activity_id).get("metadata"))
            for page in pages:
                on_page[(tome, page)].append((week, day, activity_id))
    return on_page, on_day


def seances_above(graph, edition):
    """séance → {"latest": …, "first": …}: (week, day, séance) for the latest and the first earlier
    séance of the same subject that day, where one exists."""
    above = {}
    for week, _lesson, day, day_id in review_batch.days_in_weeks(graph, edition, EVERY_WEEK):
        latest_of_subject, first_of_subject = {}, {}
        for activity_id in graph.ordered_children(day_id):
            if graph.label(activity_id) != "Activity":
                continue
            subject = (graph.props(activity_id).get("metadata") or {}).get("discipline")
            if subject in latest_of_subject:
                above[activity_id] = {"latest": (week, day, latest_of_subject[subject]),
                                      "first": (week, day, first_of_subject[subject])}
            latest_of_subject[subject] = activity_id
            first_of_subject.setdefault(subject, activity_id)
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


def is_week_lesson(printed):
    return printed.get("pageKind") == "lecon" and (printed.get("week") or 0) >= 1


def book_frame(book, about_the_book):
    """The cover for every séance, since a fiche names the book it uses and the cover is where its
    title is printed. A séance about the book itself also gets the pages before the first lesson and
    the last printed page, which it has the pupils find."""
    cover = [page_entry(props) for printed, props in book if printed.get("pageKind") == "couverture"]
    if not about_the_book:
        return cover
    printed_pages = [(printed, props) for printed, props in book if printed.get("pageKind") != "vierge"]
    # The pages before week 1 count as the opening, the two « Familiarisation avec le monde de
    # l'écrit » pages (p. 12, the sentence; p. 13, the text) included, though they read as lessons.
    first_lesson = next((i for i, (printed, _) in enumerate(printed_pages) if is_week_lesson(printed)), 0)
    opening = [page_entry(props) for printed, props in printed_pages[:first_lesson] if printed.get("pageKind") != "couverture"]
    last = [page_entry(printed_pages[-1][1])] if printed_pages else []
    return cover + opening + last


def book_checks(metadata):
    """What a person checked by hand on the pupil's book for this séance, where the guide and the
    book disagree (metadata.bookCheck): these notes outrank the guide's own wording."""
    return [{"page": f"Tome {c.get('tome')}, p. {c.get('page')}", "note": c.get("note", "")} for c in metadata.get("bookCheck") or []]


def referenced_entry(graph, week, day, target):
    props = graph.props(target)
    tome, pages = review_batch.guide_place(props.get("metadata"))
    # The tome travels with the pages: a séance of tome 2 can point back into tome 1.
    return {"week": week, "day": day, "tome": tome, "pages": pages,
            "title": props.get("description", ""), "text": props.get("content") or ""}


def referenced_seances(graph, places, above, activity_id, text):
    """The séances a séance sends the teacher to.

    A named refer-back is found by PAGE first, in the séance's own tome: the week and day it names
    are sometimes misprinted (« Semaine 12 Jour 4 à la page 194 » is week 13). When that page holds
    no other séance of the same kind, the PAGE is the misprint (« Semaine 12, jour 1, page 175 »
    is the séance's own page; the content is on p. 174), and the named week and day are used.
    Whichever was overruled is said in the entry's note. Last, a Langage L2 séance may take its
    content from the Langage L1 séance on the page it names (Seereer week 18 day 2, p. 64).
    """
    on_page, on_day = places
    title = review_batch.comparable(graph.props(activity_id).get("description"))
    tome = review_batch.guide_place(graph.props(activity_id).get("metadata"))[0]

    def same_kind(candidates, kind_of=lambda t: t):
        # Only a séance of the same kind: where a reading merged the two, the séance already holds it.
        return [c for c in candidates
                if c[2] != activity_id and kind_of(review_batch.comparable(graph.props(c[2]).get("description"))) == kind_of(title)]

    found = []
    for named_week, named_day, page in CONTENT_ELSEWHERE.findall(text):
        named = f"Semaine {named_week}" + (f" Jour {named_day}" if named_day else "")
        by_page = same_kind(on_page.get((tome, int(page)), []))
        if by_page:
            week, day, target = by_page[0]
            entry = referenced_entry(graph, week, day, target)
            if int(named_week) != week or (named_day and int(named_day) != day):
                entry["note"] = f"le guide écrit {named}, mais la page {page} est celle de la Semaine {week} Jour {day}"
            found.append(entry)
            continue
        days = [(int(named_week), int(named_day))] if named_day else [d for d in on_day if d[0] == int(named_week)]
        by_day = same_kind([c for d in sorted(days) for c in on_day.get(d, [])])
        if by_day:
            week, day, target = by_day[0]
            entry = referenced_entry(graph, week, day, target)
            entry["note"] = f"le guide renvoie à la page {page}, mais le contenu de la {named} est page {', '.join(map(str, entry['pages']))}"
            found.append(entry)
            continue
        other_language = same_kind(on_page.get((tome, int(page)), []), kind_of=lambda t: LANGUAGE_NUMBER.sub("", t))
        if other_language:
            found.append(referenced_entry(graph, *other_language[0]))
    earlier = above.get(activity_id)
    if earlier and CONTENT_ABOVE.search(text):
        found.append(referenced_entry(graph, *earlier["latest"]))
    if earlier and CONTENT_FIRST.search(text):
        found.append(referenced_entry(graph, *earlier["first"]))
    return found


# The guide writes a kind of séance out in full the first time (« Je fais / Nous faisons / Tu fais »),
# then often prints only its step names: week 2's « L'outil de classe » names three steps and says
# nothing of how to conduct them. The earlier séance is the method. Decided by a reviewer on
# 2026-12-16: an activity with no teaching steps, no routine and no refer-back follows the latest
# earlier séance of the same kind that is written out, and the fiche says where it took it from.
# From week 10 the guide also writes a conduct as plain sentences (« E fait relire le texte plusieurs
# fois… ») or in a « Rôle de l'E » column: those are steps too.
TEACHING_STEPS = re.compile(
    r"Je fais|Nous faisons|Tu fais|Mise en situation|Expérience d.apprentissage|Rôle de l.E|\bE (?:dit|fait|demande)\b",
    re.IGNORECASE)
# « E suit la démarche … comme pour la Semaine 1, jour 2 » gives the séance a method, but only by
# pointing elsewhere: it is never itself a method to borrow (week 1 day 4's comptine says just that).
POINTS_TO_A_METHOD = re.compile(r"E suit la démarche", re.IGNORECASE)
# « Lecture L1 : Acquisition globale … (suite) » is the same kind of séance as the one without « (suite) ».
SEANCE_KIND_NOISE = re.compile(r"\(suite\)|\blecture\s+l[12]\b\s*:?", re.IGNORECASE)
# « Activité 1 : Chanson de l'alphabet » and « Étape 1 : Chanson de l'alphabet » are the same activity.
ACTIVITY_LABEL = re.compile(r"^\s*(?:activité|étape)\s*\d*\s*:?\s*", re.IGNORECASE)


def seance_kind(title):
    """What makes two séances the same kind. From week 9 most reading séances are titled just
    « Lecture L1 », and their activities (« Révision », « Vocabulaire ») carry the kind: those séances
    are one kind among themselves, matched activity by activity, never as a whole."""
    kind = review_batch.comparable(SEANCE_KIND_NOISE.sub(" ", title or "")).casefold()
    return kind or GENERIC + review_batch.comparable(title).casefold()


GENERIC = "generic:"


def activity_kind(title):
    # The guide capitalises at random: « Chanter des Comptines » one day, « … comptines » the next.
    return review_batch.comparable(ACTIVITY_LABEL.sub("", title or "")).casefold()


def same_activity(title, other):
    """Two activity titles name the same activity when nearly all their words agree: week 2 prints
    « … dans son prénom ou un mot familier » where week 1 printed « … ou mot familier »."""
    words, other_words = set(activity_kind(title).split()), set(activity_kind(other).split())
    return bool(words) and len(words & other_words) / len(words | other_words) >= 0.8


def activity_blocks(text, activity_titles):
    """The séance's text cut at each activity's heading line, as [(activity title, block)]. Where a
    heading cannot be found the cut would be a guess, so the whole text goes to every activity."""
    lines = text.split("\n")
    starts = []
    for title in activity_titles:
        wanted = review_batch.comparable(title)
        after = starts[-1] + 1 if starts else 0
        start = next((i for i in range(after, len(lines)) if review_batch.comparable(lines[i]).startswith(wanted)), None)
        if start is None:
            return [(title, text) for title in activity_titles]
        starts.append(start)
    ends = starts[1:] + [len(lines)]
    return [(title, "\n".join(lines[start:end])) for title, start, end in zip(activity_titles, starts, ends)]


def seance_activity_titles(graph, activity_id):
    activities = (graph.props(activity_id).get("metadata") or {}).get("activities") or []
    return [a.get("title") or "" for a in activities] or [graph.props(activity_id).get("description", "")]


def written_out_blocks(graph, activity_id):
    """[(activity title, block)] of the séance's activities whose text gives teaching steps."""
    text = graph.props(activity_id).get("content") or ""
    return [(title, block) for title, block in activity_blocks(text, seance_activity_titles(graph, activity_id))
            if TEACHING_STEPS.search(block)]


def seances_in_order(graph, edition):
    """[(week, day, activity id)] for every séance of the edition, in printed order."""
    return [(week, day, activity_id)
            for week, _lesson, day, day_id in review_batch.days_in_weeks(graph, edition, EVERY_WEEK)
            for activity_id in graph.ordered_children(day_id) if graph.label(activity_id) == "Activity"]


def borrowed_entry(graph, week, day, source_id, borrowed_for, source_activity, block):
    props = graph.props(source_id)
    tome, pages = review_batch.guide_place(props.get("metadata"))
    return {"for": borrowed_for, "week": week, "day": day, "tome": tome, "pages": pages,
            "title": props.get("description", ""), "activity": source_activity, "text": block}


def borrowed_demarches(graph, in_order, activity_id, routines, decisions):
    """For each activity of the séance that gives no teaching steps and follows no routine, the latest
    earlier séance of the same kind that writes the SAME activity out. Returns (borrowed, unresolved).

    An earlier séance that writes out only a different activity is a guess at the method, not the
    method: week 3's « La phrase dans un texte » borrowed week 1's « L'organisation d'un livre » and
    had the pupils open and close their book. So such a séance is borrowed whole only when a reviewer
    decided so for that kind of activity (conduct-decisions.json); otherwise the activity is
    unresolved, listed in no-conduct.json for the reviewer to decide once per kind."""
    text = graph.props(activity_id).get("content") or ""
    titles = seance_activity_titles(graph, activity_id)
    routine_names = [review_batch.comparable(routine["name"]).casefold() for routine in routines]
    unlinked = FOLLOW_UNLINKED and not routines
    blocks = dict(activity_blocks(text, titles))
    missing = [title for title, block in blocks.items()
               if not TEACHING_STEPS.search(block) and (unlinked or not POINTS_TO_A_METHOD.search(block))
               and not any(activity_kind(title) in name for name in routine_names)]
    kind = seance_kind(graph.props(activity_id).get("description"))
    position = next((i for i, (_, _, node) in enumerate(in_order) if node == activity_id), None)
    if not missing or position is None or (kind == GENERIC and not unlinked):
        return [], []
    earlier = [(week, day, node) for week, day, node in reversed(in_order[:position])
               if seance_kind(graph.props(node).get("description")) == kind]
    found, unresolved = [], []
    for title in missing:
        pointed = unlinked_method(graph, in_order, activity_id, title, blocks.get(title, "")) if unlinked else None
        if pointed:
            (week, day, node), sentence = pointed
            entry = borrowed_entry(graph, week, day, node, title, None, graph.props(node).get("content") or "")
            entry["pointer"] = sentence
            found.append(entry)
            continue
        match = next(
            ((week, day, node, source_title, block)
             for week, day, node in earlier
             for source_title, block in written_out_blocks(graph, node)
             if same_activity(source_title, title)),
            None,
        )
        if match:
            week, day, node, source_title, block = match
            found.append(borrowed_entry(graph, week, day, node, title, source_title, block))
            continue
        # A « Lecture L1 » séance shares only its activities with the one before, never its whole text.
        written_out = None if kind.startswith(GENERIC) else next(
            ((week, day, node) for week, day, node in earlier if written_out_blocks(graph, node)), None)
        decision = decision_for(decisions, activity_kind(title))
        if written_out and decision and decision.get("borrow"):
            week, day, node = written_out
            found.append(borrowed_entry(graph, week, day, node, title, None, graph.props(node).get("content") or ""))
            continue
        candidate = None
        if written_out:
            week, day, node = written_out
            candidate = {"week": week, "day": day, "title": graph.props(node).get("description", "")}
        unresolved.append({"activity": title, "kind": activity_kind(title), "candidate": candidate, "decision": decision})
    return found, unresolved


# A reviewer's decision on an activity the guide gives no conduct for, keyed by the activity's kind:
# {"borrow": true} takes the earlier séance's method whole; {"proposal": "…"} lets the fiche propose
# a conduct, under the « [proposition …] » mark FICHE_FORMAT.md describes; {"none": true} leaves the
# « [le guide ne précise pas …] » line. A key ending in « * » is a prefix: « tracer * » decides every
# tracing activity, including those the guide adds in later weeks.
DECISIONS = HERE / "conduct-decisions.json"


def decision_for(decisions, kind):
    """The decision for a kind of activity: its own, else that of the longest « prefix * » key that
    starts it (« tracer * » holds for every tracing activity the guide adds later)."""
    if kind in decisions:
        return decisions[kind]
    prefixes = [key for key in decisions if key.endswith("*") and kind.startswith(key[:-1].rstrip())]
    return decisions[max(prefixes, key=len)] if prefixes else None


# Off unless --follow-unlinked-methods: the CP reading graphs leave about one séance in five saying
# « E suit la démarche … » with no routine linked (remediation, short texts, writing before week 10),
# so its fiche had nothing to follow. With the flag, such a séance borrows the method the way an
# activity with no steps does, except that a pointer naming « semaine N, jour D » is followed to that
# day first — the rule the graph builder applies to the refer-backs it does resolve.
FOLLOW_UNLINKED = False
METHOD_POINTER = re.compile(r"E (?:suit|applique|reprend|utilise) la démarche[^.\n]*", re.IGNORECASE)
# « semaine 1, jour 2 », « jour 5 de la semaine 1 », and the guide's own typo « samaine ».
WEEK = r"s[ae]maine\W*(\d+)"
DAY = r"(?:jour|j)\W*(\d+)"
NAMED_DAY = re.compile(rf"{WEEK}\W*{DAY}", re.IGNORECASE)
NAMED_DAY_REVERSED = re.compile(rf"{DAY}\W+(?:de la |du )?{WEEK}", re.IGNORECASE)
# « la démarche du jour 1 »: a day of the séance's own week.
SAME_WEEK_DAY = re.compile(rf"\bdu {DAY}\b", re.IGNORECASE)
# What the method is for: « … pour la remédiation systématique », « … pour la leçon d'écriture ».
SUBJECT_END = r"(?:\s+(?:avec|en se|en utilisant|de la s[ae]maine|du jour|à la page|développée)\b|[,:;.]|$)"
POINTER_SUBJECT = re.compile(rf"\bpour (?:la |le |les |l['’])?(.+?){SUBJECT_END}", re.IGNORECASE)
# « E applique la démarche de la leçon de révision Semaine 10 » names its subject with « de ».
POINTER_SUBJECT_AFTER_DE = re.compile(rf"\bdémarche (?:complète )?d[eu] (?:la |le |l['’])?(.+?){SUBJECT_END}", re.IGNORECASE)
SUBJECT_FILLER = {"lecon", "de", "des", "du", "la", "le", "les", "d", "l", "seance", "activite", "demarche",
                  "complete", "semaine", "samaine", "jour", "contenu", "suivant", "ci", "dessous"}
# A séance whose own text runs this long without pointing elsewhere states its method in prose
# (the récitation séances never use « Je fais / Nous faisons »).
PROSE_METHOD_LENGTH = 800


def folded_words(text):
    """The words of a title or pointer, compared loosely: no accents, no case, no elision, no plural
    « s », so « systèmatique », « d’écriture » and « petits textes » meet « systématique »,
    « Écriture » and « petit texte »."""
    plain = unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().casefold()
    words = re.findall(r"[a-z0-9]+", plain)
    return {w[:-1] if len(w) > 3 and w.endswith("s") else w for w in words}


def pointer_subject_words(sentence):
    found = POINTER_SUBJECT.search(sentence) or POINTER_SUBJECT_AFTER_DE.search(sentence)
    words = folded_words(found.group(1)) if found else set()
    return {w for w in words if w not in SUBJECT_FILLER and not re.search(r"\d", w)}


def names_subject(graph, node, subject):
    """Does the séance's title, or one of its activity titles, name every word of the subject?"""
    titles = [graph.props(node).get("description", ""), *seance_activity_titles(graph, node)]
    return any(subject <= folded_words(t) for t in titles)


def seance_language(graph, node):
    """« L1 » or « L2 » as the title says, or None (« Lecture L1/L2 » says both)."""
    found = set(re.findall(r"\bL([12])\b", graph.props(node).get("description", "")))
    return found.pop() if len(found) == 1 else None


def states_a_method(graph, node):
    """Written out with teaching steps, or in prose long enough to be a method, never a pointer."""
    content = graph.props(node).get("content") or ""
    if METHOD_POINTER.search(content):
        return bool(written_out_blocks(graph, node))
    return bool(written_out_blocks(graph, node)) or len(content) >= PROSE_METHOD_LENGTH


def same_kind(graph, a, b):
    return folded_words(seance_kind(graph.props(a).get("description"))) == folded_words(seance_kind(graph.props(b).get("description")))


def named_day(sentence, own_week):
    for pattern, week_group, day_group in ((NAMED_DAY, 1, 2), (NAMED_DAY_REVERSED, 2, 1)):
        found = pattern.search(sentence)
        if found:
            return int(found.group(week_group)), int(found.group(day_group))
    found = SAME_WEEK_DAY.search(sentence)
    return (own_week, int(found.group(1))) if found else None


def unlinked_method(graph, in_order, activity_id, title, block):
    """The séance an unlinked « E suit la démarche … » sends the teacher to, or None.

    Named day first: the séance of that day whose title names the pointer's subject, else one of the
    same kind. Else the latest earlier séance whose title names the subject, else the first later
    one (writing and récitation are written out only from a later week). Among equals, one in the
    same language (L1 or L2) wins. The fiche borrows that séance's text and says where it came from."""
    sentence = next(iter(METHOD_POINTER.findall(block)), "")
    if not sentence:
        return None
    subject = pointer_subject_words(sentence)
    position = next((i for i, (_, _, node) in enumerate(in_order) if node == activity_id), len(in_order))
    own_week = in_order[position][0] if position < len(in_order) else None
    language = seance_language(graph, activity_id)

    def best(candidates):
        candidates = [c for c in candidates if c[2] != activity_id and states_a_method(graph, c[2])]
        same_language = [c for c in candidates if seance_language(graph, c[2]) in (language, None)]
        return (same_language or candidates or [None])[0]

    day = named_day(sentence, own_week)
    if day:
        that_day = [c for c in in_order if (c[0], c[1]) == day]
        own_activity = {w for w in folded_words(ACTIVITY_LABEL.sub("", title or "")) if w not in SUBJECT_FILLER}
        pick = (best([c for c in that_day if subject and names_subject(graph, c[2], subject)])
                or best([c for c in that_day if same_kind(graph, c[2], activity_id)])
                or best([c for c in that_day if own_activity and names_subject(graph, c[2], own_activity)]))
        if pick:
            return pick, sentence
    if subject:
        naming = lambda c: names_subject(graph, c[2], subject)
        pick = (best([c for c in reversed(in_order[:position]) if naming(c)])
                or best([c for c in in_order[position + 1:] if naming(c)]))
        if pick:
            return pick, sentence
    pick = (best([c for c in reversed(in_order[:position]) if same_kind(graph, c[2], activity_id)])
            or best([c for c in in_order[position + 1:] if same_kind(graph, c[2], activity_id)]))
    return (pick, sentence) if pick else None


def proposals_for(unresolved):
    """The reviewer's proposals, appended to the séance's text where the writer and judge read them."""
    return "".join(f"\n\n[Décision du relecteur : {entry['decision']['proposal']}]"
                   for entry in unresolved if (entry["decision"] or {}).get("proposal"))


WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")
# A word printed in this few séances of the edition, or fewer, is the content of a lesson (« dara »,
# « Penda », « jangitkaa »), not the vocabulary of the guide's methods, which recurs in many.
RARE_IN_EDITION = 3


def words_of(text):
    return {word.casefold() for word in WORD.findall(text or "") if len(word) >= 3}


def edition_word_counts(graph, in_order):
    """word → in how many séances of the edition it is printed."""
    counts = collections.Counter()
    for _week, _day, node in in_order:
        props = graph.props(node)
        counts.update(words_of(f"{props.get('description', '')}\n{props.get('content') or ''}"))
    return counts


# Where a method's EXAMPLE lesson starts on a line, rather than the method itself: « Exemple : … »,
# « Situation 1 : … », and the answer the teacher demonstrates, « … Je dis : dans les mots dara et
# radi … ». The rest of a routine — its teacher script, in French or in the national language — is
# the method, and a fiche reuses it on purpose.
EXAMPLE_START = re.compile(r"^\W*(?:exemples?|ex\.|situation\s*\d*)\s*:|\bje dis\s*:", re.IGNORECASE)


def example_lines(texts):
    """The example part of each line that has one: from its marker to the end of the line."""
    return [line[match.start():] for text in texts for line in text.split("\n") if (match := EXAMPLE_START.search(line))]


def example_only_words(own_sources, example_sources, word_counts):
    """The words of a routine's or a borrowed séance's EXAMPLE that this séance does not have: the
    example belongs to another lesson, and a fiche that says « dara et radi » or « Nam o jangitkaa o
    ñuxur ? » teaches that lesson's content instead of its own. The free check after writing
    (judge/fiche-checks.mjs) sends a fiche back to the writer when it uses one."""
    own = set().union(*map(words_of, own_sources))
    example = set().union(*map(words_of, example_sources)) if example_sources else set()
    return sorted(word for word in example - own if word_counts[word] <= RARE_IN_EDITION)


# A row of letters or syllables in the pupil's book starts with its symbol.
ROW_SYMBOLS = "★▲■●♥☾"


def page_facts(pages):
    """What a writer has been seen to get wrong about a page, read off it once: how many rows of
    letters it prints, and whether any of them holds a capital (« p. 10 » holds none)."""
    facts = []
    for page in pages:
        rows = [line for line in page["content"].split("\n") if line.strip()[:1] in ROW_SYMBOLS]
        if rows:
            facts.append({"page": page["page"], "rows": len(rows), "capitals": any(c.isupper() for row in rows for c in row)})
    return facts


def fiche_input(graph, course_id, edition, place, activity_id, number, places, above, in_order, decisions, word_counts):
    """The séance's input file, and its activities whose conduct no source gives (see borrowed_demarches)."""
    week, lesson, day = place
    props = graph.props(activity_id)
    metadata = props.get("metadata") or {}
    activities = metadata.get("activities") or []
    tome, pages = review_batch.guide_place(metadata)
    routines = graph.routines_of_activity(activity_id)
    referenced = referenced_seances(graph, places, above, activity_id, props.get("content") or "")
    # A refer-back already says how to conduct the séance, and a routine how to conduct its activity.
    borrowed, unresolved = ([], []) if referenced else borrowed_demarches(graph, in_order, activity_id, routines, decisions)
    course_name = graph.props(course_id).get("description", "")
    cited = pupil_book_pages(graph, activity_id)
    book = book_pages(graph, course_id, tome)
    text = (props.get("content") or "") + proposals_for(unresolved)
    pupil_pages = {
        "pupilBook": cited,
        "lessonPages": lesson_pages(book, week, lesson, {page["page"] for page in cited}),
        "bookFrame": book_frame(book, ABOUT_THE_BOOK.search(f"{props.get('description', '')} {props.get('content') or ''}")),
    }
    own_sources = [props.get("description", ""), text, json.dumps(graph.standards_of(activity_id), ensure_ascii=False),
                   json.dumps(referenced, ensure_ascii=False), json.dumps(pupil_pages, ensure_ascii=False),
                   json.dumps(book_checks(metadata), ensure_ascii=False)]
    example_sources = example_lines([step for routine in routines for step in routine["steps"]] + [entry["text"] for entry in borrowed])
    data = {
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
        "text": text,
        "routines": routines,
        "referenced": referenced,
        "borrowed": borrowed,
        **pupil_pages,
        "bookChecks": book_checks(metadata),
        "pageFacts": page_facts([*cited, *pupil_pages["lessonPages"], *pupil_pages["bookFrame"]]),
        "exampleOnly": example_only_words(own_sources, example_sources, word_counts),
    }
    return data, unresolved


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--batch", required=True)
    parser.add_argument("--graph", required=True)
    parser.add_argument("--compare-graph")
    parser.add_argument("--out", required=True)
    parser.add_argument("--decisions", default=str(DECISIONS),
                        help="a reviewer's decisions on activities with no conduct (default: conduct-decisions.json)")
    parser.add_argument("--follow-unlinked-methods", action="store_true",
                        help="a séance saying « E suit la démarche … » with no routine borrows the séance it points to")
    args = parser.parse_args()
    global FOLLOW_UNLINKED
    FOLLOW_UNLINKED = args.follow_unlinked_methods
    decisions_path = pathlib.Path(args.decisions)
    decisions = {review_batch.comparable(kind).casefold(): decision
                 for kind, decision in (json.loads(decisions_path.read_text()) if decisions_path.exists() else {}).items()}

    batch = json.load(open(args.batch))
    edition, weeks = batch["edition"], review_batch.week_range(batch["weeks"])
    graphs = {"ours": AlignedGraph(args.graph)}
    if args.compare_graph:
        graphs["pydelity"] = AlignedGraph(args.compare_graph)
    indexes = {name: seance_index(graph, edition, weeks) for name, graph in graphs.items()}
    pages = {name: seances_by_page(graph, edition) for name, graph in graphs.items()}
    above = {name: seances_above(graph, edition) for name, graph in graphs.items()}
    courses = {name: graph.course(edition) for name, graph in graphs.items()}
    in_order = {name: seances_in_order(graph, edition) for name, graph in graphs.items()}
    word_counts = {name: edition_word_counts(graph, in_order[name]) for name, graph in graphs.items()}

    out = pathlib.Path(args.out)
    (out / "inputs").mkdir(parents=True, exist_ok=True)
    fiches, no_conduct, rank, number = [], [], collections.Counter(), 0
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
            data, unresolved = fiche_input(graphs[name], courses[name], edition, (week, lesson, day), activity_id, number,
                                           pages[name], above[name], in_order[name], decisions, word_counts[name])
            no_conduct += [{"fiche": fiche_id, "week": week, "day": day, "title": data["title"], **entry} for entry in unresolved]
            (out / "inputs" / f"{fiche_id}.json").write_text(json.dumps(data, ensure_ascii=False, indent=1))
            fiches.append({"fiche": fiche_id, "seance": seance["id"], "graph": name, "heading": seance["heading"]})

    (out / "fiches.json").write_text(json.dumps(fiches, ensure_ascii=False, indent=1))
    (out / "no-conduct.json").write_text(json.dumps(no_conduct, ensure_ascii=False, indent=1))
    by_graph = collections.Counter(f["graph"] for f in fiches)
    print(f"{len(fiches)} fiches to write: " + ", ".join(f"{n} from {g}" for g, n in by_graph.items()))
    undecided = sorted({entry["kind"] for entry in no_conduct if not entry["decision"]})
    if undecided:
        print(f"{len(undecided)} kind(s) of activity with no conduct and no decision (no-conduct.json): " + "; ".join(undecided))


if __name__ == "__main__":
    main()
