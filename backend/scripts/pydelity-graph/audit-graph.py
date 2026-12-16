"""Audit a CI reading graph built from pydelity's domain.json against the contract in BUILD_PROMPT.md.

Every node the builder quotes from the guide points back at the pydelity text it came from
(`metadata.source.pointer`), so each check here is mechanical: is every séance there with the right
kind, is every line the guide's own, does every séance follow the latest full printing of each
routine it uses, in its own discipline, is every step of that printing there, and does every lesson
séance have its fiche section. A failure names the node, the guide page and the rule.

The report opens with what the guide itself holds, read from domain.json alone: the full printings
that refer-backs reach, and the refer-backs that name a démarche never printed in full before them.

What it cannot check: which activity a free-prose refer-back ("E suit la démarche pour la dictée à
l'adulte") means. For those it checks the discipline and that the routine is the latest printing of
its own activity; whether it is the right activity is for the team, on the sample.

  python3 audit-graph.py <knowledge_graph.json> <domain.json> [AUDIT.md] [--page-offset 1]
  python3 audit-graph.py --self-test

Exit code 1 when any blocking check fails.
"""

import json
import re
import sys
import unicodedata
from collections import defaultdict

PHASES = {
    "1 Mise en train / Révision",
    "2 Présentation / Découverte (Je fais)",
    "3 Pratique guidée (Nous faisons)",
    "4 Pratique autonome (Tu fais)",
    "5 Évaluation / Contrôle",
}
PROVENANCES = {"quoted-from-guide", "inferred-from-guide", "document"}
LABELS = {
    "Course", "StandardsFramework", "StandardsFrameworkItem", "LessonGrouping", "Lesson", "Activity",
    "Assessment", "Material", "LearningComponent", "InstructionalRoutine", "TeachingLearningMaterial",
    "DocumentSection", "Formatter", "FormatterSpec",
}
EDGE_TYPES = {"hasPart", "hasChild", "hasEducationalAlignment", "supports", "usesRoutine", "covers"}

# "E suit la démarche pour la leçon de Langage L1, Activité : Acquisition, en se référant…"
REFERS_BACK = re.compile(r"\b(?:E suit|En suivant|E utilise) (?:la|les) démarches?\b", re.I)
# Both are searched inside the refer-back sentence only, never in a heading.
NAMED_DEMARCHES = re.compile(r"Activités?\s*:\s*(.+?)(?:,|\.|\s+en se r|\s+avec|$)", re.I)
NAMED_DISCIPLINE = re.compile(r"démarches? (?:pour|de) (?:la|les) leçons? de ([^,:.]+?\bL[12])\b", re.I)
SEANCE_POINTER = re.compile(r"^/lesson_days/(\d+)/sessions/(\d+)$")
DAY_POINTER = re.compile(r"^/lesson_days/(\d+)$")
# A routine's name: "Langage L1 – Acquisition (Semaine 9)"; "(Semaine 1, Jour 2)", then ", p.15",
# when the same activity is printed, and followed, twice in one week.
ROUTINE_NAME = re.compile(r"^(?P<discipline>.+?) – (?P<activity>.+?)(?: \(Semaine \d+(?:, Jour \d+)?(?:, p\.\d+)?\))?$")
# What may sit between two quoted pieces on one line: "Dialogue L1/L2 : …", "Rôle de l'E : …", "- …".
SEPARATORS = re.compile(r"[\s:;,.\-–—•/|()\[\]«»\"'*]+")


# ─── Text helpers ─────────────────────────────────────────────────────────────

def normalize(text):
    text = unicodedata.normalize("NFC", text if isinstance(text, str) else "")
    text = text.replace("’", "'").replace(" ", " ")
    return re.sub(r"\s+", " ", text).strip()


def key(text):
    return normalize(text).casefold()


# A day is an integration (or evaluation) day when its page tab prints no « Leçon N ». Testing
# for the word « Intégration » missed the tabs that name the week in the first language only
# (CP: « SEMAINE 9 : Boole mooñ ») and every « Évaluation de niveau » day.
LESSON_NUMBER = re.compile(r"le[cç]on\s*\d", re.I)


# A refer-back that says where its démarche is printed (« …de la semaine 1, jour 2 pour… ») follows
# the printing on that day, not the latest one of its name (BUILD_PROMPT.md, decided 2026-12-16).
PINNED_DAY = [re.compile(r"semaine\s*(?P<week>\d+)\s*[,:]?\s*(?:et\s+)?(?:au\s+)?jour\s*(?P<day>\d+)"),
              re.compile(r"jour\s*(?P<day>\d+)\s*(?:de\s+la\s+)?semaine\s*(?P<week>\d+)")]


def unaccented(text):
    text = unicodedata.normalize("NFD", key(text))
    return "".join(char for char in text if unicodedata.category(char) != "Mn")


def pinned_day(sentence):
    for pattern in PINNED_DAY:
        found = pattern.search(unaccented(sentence))
        if found:
            return int(found.group("week")), int(found.group("day"))
    return None


def tab_number(day, part, pattern):
    """A day's week or day number: pydelity's own field, else read from the page tab."""
    found = re.search(r"\d+", day.get(part) or "") or re.search(pattern + r"\s*(\d+)", unaccented(day.get("tab_label")))
    return int(found.group(found.lastindex or 0)) if found else None


def is_integration_day(day):
    return not (LESSON_NUMBER.search(day.get("tab_label") or "") or LESSON_NUMBER.search(day.get("lesson") or ""))


def discipline_of(subject):
    """"Lecture L1 : Révision" → "Lecture L1"; with no L1/L2, the part before " : "."""
    subject = normalize(subject)
    with_language = re.match(r"^(.*?\bL[12])\b", subject)
    return with_language.group(1) if with_language else subject.split(" : ")[0]


def activity_name(title):
    """"Activité 1 : Acquisition" → "Acquisition"."""
    return normalize(re.sub(r"^Activit[ée]s?\s*\d*\s*:\s*", "", normalize(title), flags=re.I))


def name_keys(name):
    """A name answers to its whole text and, when bilingual ("Fido mawɗo / Dictée à l'adulte L1"), its last half."""
    return {key(name), key((name or "").split("/")[-1])} - {""}


def same_discipline(first, second):
    """"Récitation L2" is the discipline of a "Poésie – Récitation L2" séance. An empty one matches nothing.
    Seereer prints « Poésie - Récitation L1 » with a hyphen on one page and an en dash on the next."""
    first, second = (key(text).replace(" - ", " – ") for text in (first, second))
    return bool(first and second) and (first.endswith(second) or second.endswith(first))


def minutes_in(duration):
    found = re.search(r"(\d+)\s*min", duration or "")
    return int(found.group(1)) if found else None


def iso_minutes(value):
    found = re.fullmatch(r"PT(\d+)M", value or "")
    return int(found.group(1)) if found else None


def order(pointer):
    return tuple(int(number) for number in re.findall(r"\d+", pointer or ""))


def within(pointer, scope):
    return pointer == scope or (pointer or "").startswith(scope + "/")


# ─── What the guide holds (domain.json alone) ─────────────────────────────────

class Guide:
    def __init__(self, domain, page_offset):
        self.value = domain["value"]
        self.page_offset = page_offset
        # pointer → every text pydelity holds at or under it, in printed order. The text is read from
        # the tree itself (`value`), because `strings[].plain` is empty for a third of the guide's
        # strings, and the `plain` variant is added where it differs (« infé-rieure » / « inférieure »).
        self.under = defaultdict(list)
        self._walk(self.value, "")
        pages = defaultdict(set)
        for entry in domain.get("strings", []):
            pointer = entry["pointer"]
            plain = entry.get("plain")
            if isinstance(plain, str) and normalize(plain) and normalize(plain) != normalize(self.text_at(pointer)):
                self._add(pointer, plain)
            cited = {page for citation in entry.get("citations", []) for page in citation.get("pages", [])}
            for ancestor in self._ancestors(pointer):
                pages[ancestor] |= cited
        self.page_indices = {pointer: sorted(found) for pointer, found in pages.items()}
        self.seances, self.activities, self.home, self.days = {}, {}, set(), {}
        self._read_lesson_days()
        self.printings_cache = self.printings()

    def _walk(self, node, pointer):
        if isinstance(node, dict):
            for name, child in node.items():
                self._walk(child, f"{pointer}/{name}")
        elif isinstance(node, list):
            for index, child in enumerate(node):
                self._walk(child, f"{pointer}/{index}")
        elif isinstance(node, str) and normalize(node):
            self._add(pointer, node)

    def _add(self, pointer, text):
        for ancestor in self._ancestors(pointer):
            self.under[ancestor].append(text)

    @staticmethod
    def _ancestors(pointer):
        parts = pointer.strip("/").split("/")
        return ["/" + "/".join(parts[:length]) for length in range(1, len(parts) + 1)]

    def _read_lesson_days(self):
        for day_index, day in enumerate(self.value["lesson_days"]):
            day_pointer = f"/lesson_days/{day_index}"
            integration = is_integration_day(day)
            self.days[day_pointer] = {"integration": integration}
            if day.get("home_activities"):
                self.home.add(f"{day_pointer}/home_activities")
            for session_index, session in enumerate(day["sessions"]):
                pointer = f"{day_pointer}/sessions/{session_index}"
                self.seances[pointer] = {
                    "week_day": (tab_number(day, "week", "semaine"), tab_number(day, "day", "jour")),
                    "discipline": discipline_of(session.get("subject")),
                    "kind": "integration" if integration else "lesson",
                    "activities": len(session["activities"]),
                }
                for activity_index, activity in enumerate(session["activities"]):
                    self._read_activity(f"{pointer}/activities/{activity_index}", pointer, activity, integration)

    def _read_activity(self, pointer, seance_pointer, activity, integration):
        text = " ".join(normalize(piece) for piece in self.under.get(pointer, []))
        refers = REFERS_BACK.search(text)
        sentence = re.split(r"(?<=[.!?])\s", text[refers.start():], maxsplit=1)[0] if refers else ""
        has_steps = bool(activity.get("steps") or activity.get("tables"))
        self.activities[pointer] = {
            "seance": seance_pointer,
            "name": activity_name(activity.get("title")),
            # A printing in full sets out the steps and does not itself refer back: a refer-back may
            # lay the day's content out as "Étape 1 : Découvrir le vocabulaire…", which is no printing.
            "full": has_steps and not refers and not integration,
            "sentence": sentence,
            "minutes": minutes_in(activity.get("duration")),
            # The units a routine built from this printing must quote: every table row and every step.
            "units": [f"{pointer}/tables/{t}/rows/{r}" for t, table in enumerate(activity.get("tables") or [])
                      for r in range(len(table.get("rows") or []))]
                     + [f"{pointer}/steps/{s}" for s in range(len(activity.get("steps") or []))],
        }

    def text_at(self, pointer):
        node = self.value
        for part in pointer.strip("/").split("/") if pointer.strip("/") else []:
            if isinstance(node, list) and part.isdigit() and int(part) < len(node):
                node = node[int(part)]
            elif isinstance(node, dict) and part in node:
                node = node[part]
            else:
                return None
        return node if isinstance(node, str) else None

    def resolves(self, pointer):
        node = self.value
        for part in pointer.strip("/").split("/") if pointer.strip("/") else []:
            if isinstance(node, list) and part.isdigit() and int(part) < len(node):
                node = node[int(part)]
            elif isinstance(node, dict) and part in node:
                node = node[part]
            else:
                return False
        return True

    def quotable(self, pointer):
        """The pieces a node quoted from `pointer` may be made of: its texts, and the headers of the
        table it sits in ("Rôle de l'E : Prononce…")."""
        texts = list(self.under.get(pointer, []))
        table = re.match(r"^(.*/tables/\d+)/", pointer + "/")
        if table:
            texts += self.under.get(table.group(1) + "/column_headers", [])
        return sorted({normalize(piece) for text in texts for piece in [text, *text.split("\n")] if normalize(piece)},
                      key=len, reverse=True)

    def where(self, pointer):
        """A reader's address for a pointer: "Semaine 13 | Jour 2 | Leçon 26 · Langage L1 Séance 2 · p.174"."""
        found = re.match(r"^/lesson_days/(\d+)(?:/sessions/(\d+))?", pointer or "")
        if not found:
            return pointer or "?"
        day = self.value["lesson_days"][int(found.group(1))]
        parts = [day.get("tab_label") or ""]
        if found.group(2) is not None:
            session = day["sessions"][int(found.group(2))]
            parts.append(" ".join(filter(None, [session.get("subject"), session.get("session_badge")])) or "(no subject)")
        pages = self.page_indices.get(pointer) or []
        if pages:
            parts.append("p." + ", ".join(str(page + self.page_offset) for page in pages[:3]))
        return " · ".join(parts)

    # ── Routines the guide implies ──

    def printings(self):
        """(discipline, name key) → every full printing of that activity, in page order."""
        found = defaultdict(list)
        for pointer in sorted(self.activities, key=order):
            activity = self.activities[pointer]
            if activity["full"]:
                for name in name_keys(activity["name"]):
                    found[(self.seances[activity["seance"]]["discipline"], name)].append(pointer)
        return found

    def latest_printing(self, discipline, name, at):
        """The printing a séance follows: the latest full printing of that discipline's activity at or
        before `at` (decided 2026-12-15: a re-printing at a period's start replaces the earlier one)."""
        printings = self.printings_cache
        wanted = name_keys(name)
        candidates = [pointer for (told_in, told_name), pointed in printings.items()
                      if same_discipline(told_in, discipline) and told_name in wanted
                      for pointer in pointed if order(pointer) <= order(at)]
        return max(candidates, key=order, default=None)

    def refer_discipline(self, pointer):
        """The discipline a refer-back follows: the one its sentence names, else its séance's."""
        activity = self.activities[pointer]
        said = NAMED_DISCIPLINE.search(activity["sentence"])
        return discipline_of(said.group(1)) if said else self.seances[activity["seance"]]["discipline"]

    def named_demarches(self, pointer):
        """The démarches a refer-back names in the explicit form, or [] when it names them in free prose.

        "…leçon de Langage L1, Activité : Acquisition et Consolidation, en se…" → ["Acquisition", "Consolidation"]
        "E suit la démarche pour la dictée à l'adulte" → [] (free prose: the builder resolves it)
        """
        found = NAMED_DEMARCHES.search(self.activities[pointer]["sentence"])
        if not found:
            return []
        # pydelity sometimes runs a heading, its duration and the sentence into one string.
        names = re.split(r"\s+\d+\s*min\b|\s+(?:E suit|En suivant)\b", found.group(1))[0]
        return [normalize(part) for part in re.split(r"\s+et\s+", names) if normalize(part)]

    def expected_printings(self, pointer):
        """For an explicit refer-back: (discipline, name, the printing it should follow or None)."""
        discipline = self.refer_discipline(pointer)
        return [(discipline, name, self.latest_printing(discipline, name, pointer)) for name in self.named_demarches(pointer)]

    def refer_backs(self):
        return sorted((pointer for pointer, activity in self.activities.items() if activity["sentence"]), key=order)


# ─── The graph ────────────────────────────────────────────────────────────────

class Graph:
    def __init__(self, graph):
        self.nodes = {node["id"]: node for node in graph["nodes"]}
        self.edges = graph["relationships"]
        self.out = defaultdict(list)
        self.into = defaultdict(list)
        for edge in self.edges:
            self.out[(edge["start"], edge["type"])].append(edge["end"])
            self.into[(edge["end"], edge["type"])].append(edge["start"])

    def label(self, node_id):
        return self.nodes[node_id]["labels"][0] if node_id in self.nodes else None

    def props(self, node_id):
        return self.nodes[node_id].get("properties", {})

    def meta(self, node_id):
        metadata = self.props(node_id).get("metadata")
        return metadata if isinstance(metadata, dict) else {}

    def source(self, node_id):
        source = self.meta(node_id).get("source")
        return source.get("pointer") if isinstance(source, dict) else None

    def name(self, node_id):
        """The first line of the description, in full: a routine's name."""
        return normalize((self.props(node_id).get("description") or "").split("\n")[0])

    def title(self, node_id):
        return self.name(node_id)[:80]

    def with_label(self, label):
        return [node_id for node_id in self.nodes if self.label(node_id) == label]


# ─── Checks ───────────────────────────────────────────────────────────────────

class Audit:
    def __init__(self, graph, guide):
        self.graph = graph
        self.guide = guide
        self.results = []  # (check id, title, blocking, failures, checked count)

    def check(self, check_id, title, blocking, checked, failures):
        self.results.append((check_id, title, blocking, failures, checked))

    @property
    def blocking_failures(self):
        return sum(len(failures) for _, _, blocking, failures, _ in self.results if blocking)

    def node_line(self, node_id, detail):
        pointer = self.graph.source(node_id)
        return f"{self.graph.title(node_id)} ({self.guide.where(pointer) if pointer else node_id[:8]}): {detail}"

    def run(self):
        self.structure()
        self.provenance()
        seances = self.seance_nodes()
        self.completeness(seances)
        self.hierarchy(seances)
        self.verbatim()
        self.durations(seances)
        self.alignment(seances)
        routines = self.routine_nodes()
        self.routines_are_printings(routines)
        self.routine_steps(routines)
        self.routine_links(seances, routines)
        self.free_prose_refer_backs(seances)
        self.fiche_document(seances)

    # S1 The envelope is well formed and canonical.
    def structure(self):
        failures = []
        if len(self.graph.nodes) != len({node["id"] for node in self.graph.nodes.values()}):
            failures.append("duplicate node ids")
        for node_id, node in self.graph.nodes.items():
            unknown = [label for label in node["labels"] if label not in LABELS]
            if unknown:
                failures.append(f"{self.graph.title(node_id)}: unknown label {unknown}")
        for edge in self.graph.edges:
            if edge["type"] not in EDGE_TYPES:
                failures.append(f"edge type {edge['type']}")
            if edge["start"] not in self.graph.nodes or edge["end"] not in self.graph.nodes:
                failures.append(f"{edge['type']} edge to a missing node ({edge['start'][:8]} → {edge['end'][:8]})")
        self.check("S1", "The envelope is well formed (ids, labels, edge types, endpoints)", True,
                   len(self.graph.nodes) + len(self.graph.edges), failures)

    # S2 Every node says where it came from, and a quoted one points at text pydelity read.
    def provenance(self):
        failures = []
        for node_id in self.graph.nodes:
            provenance = self.graph.meta(node_id).get("provenance")
            if provenance not in PROVENANCES:
                failures.append(self.node_line(node_id, f"provenance is {provenance!r}"))
            elif provenance == "quoted-from-guide":
                pointer = self.graph.source(node_id)
                if not pointer:
                    failures.append(self.node_line(node_id, "quoted but has no metadata.source.pointer"))
                elif not self.guide.resolves(pointer):
                    failures.append(self.node_line(node_id, f"source {pointer} is not in domain.json"))
        self.check("S2", "Every node has a provenance; every quoted node points at pydelity's text", True,
                   len(self.graph.nodes), failures)

    def seance_nodes(self):
        """Séance pointer → its Activity nodes."""
        found = defaultdict(list)
        for node_id in self.graph.with_label("Activity"):
            pointer = self.graph.source(node_id)
            if pointer and SEANCE_POINTER.match(pointer):
                found[pointer].append(node_id)
        return found

    # C1 Every séance is in the graph once, with the kind its day gives it; so is every day's homework.
    def completeness(self, seances):
        failures = []
        for pointer in sorted(self.guide.seances, key=order):
            node_ids = seances.get(pointer, [])
            if len(node_ids) != 1:
                failures.append(f"{self.guide.where(pointer)}: {len(node_ids)} séance nodes")
                continue
            expected, actual = self.guide.seances[pointer]["kind"], self.graph.meta(node_ids[0]).get("sessionKind")
            if actual != expected:
                failures.append(self.node_line(node_ids[0], f"sessionKind {actual!r}, its day makes it {expected!r}"))
        for pointer in seances:
            if pointer not in self.guide.seances:
                failures.append(f"{pointer}: a séance node for a séance the guide does not have")
        homework = defaultdict(list)
        for node_id in self.graph.with_label("Activity"):
            if self.graph.meta(node_id).get("sessionKind") == "homework":
                homework[self.graph.source(node_id)].append(node_id)
        for pointer in sorted(self.guide.home, key=order):
            if len(homework.get(pointer, [])) != 1:
                failures.append(f"{self.guide.where(pointer)}: {len(homework.get(pointer, []))} homework nodes at {pointer}")
        for pointer in homework:
            if pointer not in self.guide.home:
                failures.append(f"{pointer}: a homework node whose source is not a day's home_activities")
        self.check("C1", "Every séance (with its kind) and every day's homework is in the graph, once", True,
                   len(self.guide.seances) + len(self.guide.home), failures)

    # C2 Week → Leçon → day → séance: each séance hangs under its own day, which hangs under a grouping.
    def hierarchy(self, seances):
        failures = []
        for pointer, node_ids in sorted(seances.items(), key=lambda item: order(item[0])):
            day_pointer = pointer.split("/sessions/")[0]
            parents = [parent for parent in self.graph.into[(node_ids[0], "hasPart")]
                       if self.graph.label(parent) in ("Lesson", "Assessment")]
            if len(parents) != 1:
                failures.append(self.node_line(node_ids[0], f"{len(parents)} day nodes above it"))
                continue
            if self.graph.source(parents[0]) != day_pointer:
                failures.append(self.node_line(node_ids[0], f"hangs under a day built from {self.graph.source(parents[0])}, not {day_pointer}"))
            if not any(self.graph.label(grouping) == "LessonGrouping" for grouping in self.graph.into[(parents[0], "hasPart")]):
                failures.append(self.node_line(parents[0], "this day is under no week or leçon grouping"))
        self.check("C2", "Each séance hangs under its own day, and each day under a week/leçon grouping", True,
                   len(seances), failures)

    # V1 Every text a quoted node holds is text pydelity read under its source.
    def verbatim(self):
        failures = []
        checked = 0
        for node_id in self.graph.nodes:
            meta = self.graph.meta(node_id)
            pointer = self.graph.source(node_id)
            if meta.get("provenance") != "quoted-from-guide" or not pointer:
                continue
            checked += 1
            props = self.graph.props(node_id)
            description = (props.get("description") or "").split("\n")
            if self.is_top_routine(node_id):
                description = description[1:]  # its name is checked by R1
            texts = [(pointer, line) for line in (props.get("content") or "").split("\n") + description]
            example = meta.get("exampleContent")
            if isinstance(example, dict) and isinstance(example.get("source"), dict):
                texts += [(example["source"].get("pointer") or "", line) for line in (example.get("text") or "").split("\n")]
            failure = self.first_unquoted(texts)
            if failure:
                failures.append(self.node_line(node_id, failure))
        self.check("V1", "Every text a quoted node holds is word for word what pydelity read under its source", True,
                   checked, failures)

    def first_unquoted(self, texts):
        pools = {}
        for pointer, line in texts:
            line = normalize(line)
            if not line:
                continue
            if pointer not in pools:
                pools[pointer] = self.guide.quotable(pointer)
            leftover = line
            for piece in pools[pointer]:
                leftover = leftover.replace(piece, " ")
            if SEPARATORS.sub("", leftover):
                return f"not the guide's words: « {line[:90]} »"
        return None

    # D1 One activity entry per printed activity, with the printed minutes; the séance's time is their sum.
    def durations(self, seances):
        failures = []
        for pointer, node_ids in seances.items():
            node_id = node_ids[0]
            entries = self.graph.meta(node_id).get("activities") or []
            printed = self.guide.seances.get(pointer, {}).get("activities", 0)
            if len(entries) != printed:
                failures.append(self.node_line(node_id, f"{len(entries)} activity entries, the guide prints {printed} activities"))
                continue
            for number, entry in enumerate(entries):
                minutes = self.guide.activities[f"{pointer}/activities/{number}"]["minutes"]
                if minutes is not None and entry.get("minutes") != minutes:
                    failures.append(self.node_line(node_id, f"activity {number + 1}: {entry.get('minutes')} min, the guide prints {minutes}"))
            total = sum(entry.get("minutes") or 0 for entry in entries)
            declared = iso_minutes(self.graph.props(node_id).get("timeRequired"))
            if entries and declared is not None and declared != total:
                failures.append(self.node_line(node_id, f"timeRequired {declared} min, activities add up to {total}"))
        self.check("D1", "One entry per printed activity, with the printed minutes, adding up", True, len(seances), failures)

    def alignment(self, seances):
        failures = [self.node_line(ids[0], "aligned to no objective") for pointer, ids in seances.items()
                    if self.guide.seances.get(pointer, {}).get("kind") == "lesson"
                    and not self.graph.out[(ids[0], "hasEducationalAlignment")]]
        self.check("A1", "Every lesson séance is aligned to an objective", False, len(seances), failures)

    def is_top_routine(self, node_id):
        return self.graph.label(node_id) == "InstructionalRoutine" and not any(
            self.graph.label(parent) == "InstructionalRoutine" for parent in self.graph.into[(node_id, "hasPart")])

    def routine_nodes(self):
        return [node_id for node_id in self.graph.with_label("InstructionalRoutine") if self.is_top_routine(node_id)]

    # R1 Each routine is one full printing, named after its discipline and activity, its example kept apart.
    def routines_are_printings(self, routines):
        failures = []
        by_source = defaultdict(list)
        for node_id in routines:
            meta = self.graph.meta(node_id)
            pointer = self.graph.source(node_id) or ""
            by_source[pointer].append(node_id)
            activity = self.guide.activities.get(pointer)
            if not activity:
                failures.append(self.node_line(node_id, "its source is not an activity of the guide"))
                continue
            if not activity["full"]:
                failures.append(self.node_line(node_id, "its source is not a printing in full (no steps, or it refers back itself)"))
            told_by = self.guide.seances[activity["seance"]]["discipline"]
            if not same_discipline(meta.get("discipline"), told_by):
                failures.append(self.node_line(node_id, f"discipline {meta.get('discipline')!r}, but the guide prints it in a {told_by or '(no subject)'} séance"))
            if not name_keys(meta.get("activity")) & name_keys(activity["name"]):
                failures.append(self.node_line(node_id, f"activity {meta.get('activity')!r}, but the printing is titled {activity['name']!r}"))
            named = ROUTINE_NAME.match(self.graph.name(node_id))
            if not named or key(named["discipline"]) != key(meta.get("discipline")) or key(named["activity"]) != key(meta.get("activity")):
                failures.append(self.node_line(node_id, "its name is not \"<discipline> – <activity> (Semaine N)\""))
            example = meta.get("exampleContent")
            if not (isinstance(example, dict) and example.get("text") and isinstance(example.get("source"), dict)):
                failures.append(self.node_line(node_id, "no exampleContent {text, source}: the printing's own content is not kept apart"))
        for pointer, node_ids in by_source.items():
            if len(node_ids) > 1:
                failures.append(f"{self.guide.where(pointer)}: {len(node_ids)} routines built from the same printing")
        self.check("R1", "Each routine is one full printing, named after its own discipline and activity", True,
                   len(routines), failures)

    # R2 A routine's steps quote every row and step of its printing, and nothing outside it.
    def routine_steps(self, routines):
        failures, review = [], []
        for node_id in routines:
            source = self.graph.source(node_id) or "?"
            steps = sorted(self.graph.out[(node_id, "hasPart")], key=lambda step: self.graph.props(step).get("position") or 0)
            if not steps:
                failures.append(self.node_line(node_id, "no steps"))
            step_sources = [self.graph.source(step) or "" for step in steps]
            for step, step_source in zip(steps, step_sources):
                if not step_source.startswith(source + "/"):
                    failures.append(self.node_line(node_id, f"step {self.graph.title(step)!r} is quoted from outside its printing"))
            for unit in self.guide.activities.get(source, {}).get("units", []):
                if not any(within(step_source, unit) for step_source in step_sources):
                    failures.append(self.node_line(node_id, f"no step quotes {unit.removeprefix(source)}"))
            phases = []
            for step in steps:
                phase = self.graph.meta(step).get("phase")
                if phase is None:
                    review.append(self.node_line(node_id, f"step {self.graph.title(step)!r} has no phase"))
                elif phase not in PHASES:
                    failures.append(self.node_line(node_id, f"step {self.graph.title(step)!r}: unknown phase {phase!r}"))
                else:
                    phases.append(phase)
            if phases != sorted(phases):
                review.append(self.node_line(node_id, "its phases go backwards: " + " → ".join(phase[0] for phase in phases)))
        self.check("R2", "Routine steps quote every row and step of their printing, and carry a known phase", True,
                   len(routines), failures)
        self.check("R3", "Steps with no phase, or phases out of order (for the experts)", False, len(routines), review)

    # R4 Every séance follows, for each routine it uses, the latest printing of that activity in the
    # discipline its sentence names; an explicit refer-back links every démarche it names that the
    # guide has printed; a printing's own séance uses its routine.
    def routine_links(self, seances, routines):
        failures, unused = [], []
        routine_by_name = {key(self.graph.name(node_id)): node_id for node_id in routines}
        for pointer, node_ids in seances.items():
            node_id = node_ids[0]
            named = set()
            for number, entry in enumerate(self.graph.meta(node_id).get("activities") or []):
                activity_pointer = f"{pointer}/activities/{number}"
                if activity_pointer not in self.guide.activities:
                    continue  # D1 reports the entry count
                if entry.get("contentFrom") and entry["contentFrom"] not in self.guide.seances:
                    failures.append(self.node_line(node_id, f"activity {number + 1}: contentFrom {entry['contentFrom']} is not a séance"))
                listed = entry.get("routines", [])
                if not isinstance(listed, list):
                    failures.append(self.node_line(node_id, f"activity {number + 1}: `routines` must be a list of names"))
                    continue
                linked_sources = set()
                for routine_name in listed:
                    routine = routine_by_name.get(key(routine_name))
                    if not routine:
                        failures.append(self.node_line(node_id, f"activity {number + 1} names routine {routine_name!r}, which does not exist"))
                        continue
                    named.add(routine)
                    linked_sources.add(self.graph.source(routine))
                    problem = self.wrong_routine(activity_pointer, routine)
                    if problem:
                        failures.append(self.node_line(node_id, f"activity {number + 1} follows {self.graph.name(routine)!r}: {problem}"))
                activity = self.guide.activities[activity_pointer]
                if activity["full"] and activity_pointer not in linked_sources and any(
                        self.graph.source(routine) == activity_pointer for routine in routines):
                    failures.append(self.node_line(node_id, f"activity {number + 1} is a printing with a routine, but does not use it"))
                for discipline, name, printing in self.guide.expected_printings(activity_pointer):
                    if printing and printing not in linked_sources:
                        failures.append(self.node_line(node_id, f"activity {number + 1} names « {name} » ({discipline}), printed at "
                                                       f"{self.guide.where(printing)}, but does not follow it"))
            if named != set(self.graph.out[(node_id, "usesRoutine")]):
                failures.append(self.node_line(node_id, "its usesRoutine edges and its activities' routine names disagree"))
        for routine in routines:
            if not self.graph.into[(routine, "usesRoutine")]:
                unused.append(self.node_line(routine, "no séance uses it"))
        self.check("R4", "Each séance follows the latest printing of each routine it uses, in the right discipline", True,
                   len(seances), failures)
        self.check("R5", "Routines no séance uses", False, len(routines), unused)

    def wrong_routine(self, activity_pointer, routine):
        """Why a séance's activity may not follow this routine, or None."""
        activity = self.guide.activities[activity_pointer]
        seance_discipline = self.guide.seances[activity["seance"]]["discipline"]
        expected = self.guide.refer_discipline(activity_pointer) if activity["sentence"] else seance_discipline
        if not expected:
            return "neither the séance's subject nor its sentence names a discipline (list it for the experts)"
        actual = self.graph.meta(routine).get("discipline")
        if not same_discipline(actual, expected):
            return f"a {actual} routine, where the guide says {expected}"
        printed = self.guide.activities.get(self.graph.source(routine))
        pinned = pinned_day(activity["sentence"]) if activity["sentence"] else None
        if pinned and printed and self.guide.seances[printed["seance"]]["week_day"] == pinned:
            return None  # the printing on the day its sentence names: the guide's own pointer
        latest = self.guide.latest_printing(actual, self.graph.meta(routine).get("activity"), activity_pointer)
        if latest and self.graph.source(routine) != latest:
            return f"the latest printing before it is {self.guide.where(latest)}"
        return None

    # R6 Free-prose refer-backs ("E suit la démarche pour la dictée à l'adulte") that reach no routine.
    def free_prose_refer_backs(self, seances):
        open_cases = []
        free = [pointer for pointer in self.guide.refer_backs() if not self.guide.named_demarches(pointer)]
        for pointer in free:
            seance_pointer, number = pointer.rsplit("/activities/", 1)
            node_ids = seances.get(seance_pointer)
            entries = (self.graph.meta(node_ids[0]).get("activities") or []) if node_ids else []
            entry = entries[int(number)] if int(number) < len(entries) else {}
            if not entry.get("routines"):
                open_cases.append(f"{self.guide.where(seance_pointer)}: « {self.guide.activities[pointer]['sentence'][:110]} »")
        self.check("R6", "Free-prose refer-backs that reach no routine (each must be in BUILD_REPORT.md for the experts)", False,
                   len(free), open_cases)

    # F1 One fiche document; one section per lesson séance, covering it and nothing else.
    def fiche_document(self, seances):
        failures = []
        documents = self.graph.with_label("TeachingLearningMaterial")
        courses = self.graph.with_label("Course")
        if len(documents) != 1:
            failures.append(f"{len(documents)} fiche documents, expected 1")
        for document in documents:
            if not set(self.graph.out[(document, "covers")]) & set(courses):
                failures.append(f"{self.graph.title(document)}: covers no Course")
            formatters = [part for part in self.graph.out[(document, "hasPart")] if self.graph.label(part) == "Formatter"]
            specs = [spec for formatter in formatters for spec in self.graph.out[(formatter, "hasPart")]]
            if not specs:
                failures.append(f"{self.graph.title(document)}: no Formatter with FormatterSpecs (the fiche template)")
            elif not any("routine" in key(self.graph.props(spec).get("content")) for spec in specs):
                failures.append(f"{self.graph.title(document)}: the template never says a fiche follows the routine's steps")
        covered = defaultdict(list)
        for section in self.graph.with_label("DocumentSection"):
            targets = self.graph.out[(section, "covers")]
            if len(targets) != 1:
                failures.append(f"{self.graph.title(section)}: covers {len(targets)} nodes, expected 1")
            for target in targets:
                covered[target].append(section)
                if self.guide.seances.get(self.graph.source(target) or "", {}).get("kind") != "lesson":
                    failures.append(f"{self.graph.title(section)}: covers something that is not a lesson séance")
            if not any(self.graph.label(parent) == "TeachingLearningMaterial" for parent in self.graph.into[(section, "hasPart")]):
                failures.append(f"{self.graph.title(section)}: not under the fiche document")
        lessons = [(pointer, ids) for pointer, ids in seances.items() if self.guide.seances.get(pointer, {}).get("kind") == "lesson"]
        for pointer, node_ids in sorted(lessons, key=lambda item: order(item[0])):
            if len(covered.get(node_ids[0], [])) != 1:
                failures.append(f"{self.guide.where(pointer)}: {len(covered.get(node_ids[0], []))} fiche sections")
        self.check("F1", "One fiche document, one section per lesson séance, the template attached", True, len(lessons), failures)


# ─── Report ───────────────────────────────────────────────────────────────────

def report(audit, guide, graph_path, domain_path):
    refer_backs = guide.refer_backs()
    explicit = [pointer for pointer in refer_backs if guide.named_demarches(pointer)]
    reached, unreached = defaultdict(int), []
    for pointer in explicit:
        for discipline, name, printing in guide.expected_printings(pointer):
            if printing:
                reached[printing] += 1
            else:
                unreached.append((pointer, discipline, name))
    lines = [
        "# Graph audit", "",
        f"Graph `{graph_path}` against pydelity's `{domain_path}`.", "",
        f"**{'BLOCKED' if audit.blocking_failures else 'PASSES'}**: {audit.blocking_failures} blocking failure(s).", "",
        "## What the guide holds", "",
        f"- {len(guide.seances)} séances over {len(guide.value['lesson_days'])} days, "
        f"{sum(1 for seance in guide.seances.values() if seance['kind'] == 'integration')} of them on integration days.",
        f"- {sum(1 for activity in guide.activities.values() if activity['full'])} activities printed in full; "
        f"{len(refer_backs)} that refer back to a démarche.",
        f"- {len(explicit)} refer-backs name their démarche explicitly (\"Activité : …\"); {len(unreached)} name one the guide "
        "has not printed in full before them, for that discipline: cases for the experts, listed below. The other "
        f"{len(refer_backs) - len(explicit)} name it in free prose; the builder resolves them and R6 lists what it left open.", "",
        "### Printings that explicit refer-backs follow", "",
        "A séance follows the latest full printing before it. Free-prose refer-backs add more.", "",
        "| Activity | Printed in full | Explicit refer-backs |", "|---|---|---|",
    ]
    for pointer in sorted(reached, key=order):
        discipline = guide.seances[guide.activities[pointer]["seance"]]["discipline"] or "(no subject)"
        lines.append(f"| {discipline} – {guide.activities[pointer]['name']} | {guide.where(guide.activities[pointer]['seance'])} | {reached[pointer]} |")
    lines += ["", "### Explicit refer-backs to a démarche not printed in full before them, for that discipline", ""]
    for pointer, discipline, name in unreached:
        lines.append(f"- {guide.where(guide.activities[pointer]['seance'])}: {discipline or '(no subject)'} – {name}")
    lines += ["", "## Checks", "", "| Check | | Checked | Failures |", "|---|---|---|---|"]
    for check_id, title, blocking, failures, checked in audit.results:
        mark = ("❌" if blocking else "⚠️") if failures else "✅"
        lines.append(f"| {check_id} {title} | {mark} | {checked} | {len(failures)} |")
    for check_id, title, blocking, failures, _ in audit.results:
        if failures:
            lines += ["", f"### {check_id} {title} ({'blocking' if blocking else 'for review'})", ""]
            lines += [f"- {failure}" for failure in failures[:40]]
            if len(failures) > 40:
                lines.append(f"- … and {len(failures) - 40} more")
    return "\n".join(lines) + "\n"


def audit_files(graph_path, domain_path, page_offset):
    guide = Guide(json.load(open(domain_path, encoding="utf-8")), page_offset)
    audit = Audit(Graph(json.load(open(graph_path, encoding="utf-8"))), guide)
    audit.run()
    return audit, guide


# ─── Self-test: a small guide, a good graph, and the mistakes it must catch ───

def self_test():
    def table(*rows):
        return [{"column_headers": ["Étapes", "Rôle de l'E", "Activités des LVs"], "rows": [{"cells": list(row)} for row in rows]}]

    def printing(title, minutes, *rows):
        return {"title": title, "duration": f"{minutes} min", "paragraphs": [], "tables": table(*rows), "steps": []}

    def refer(title, minutes, sentence):
        return {"title": title, "duration": f"{minutes} min", "tables": [], "steps": [], "paragraphs": [{"text": sentence}]}

    acquisition = printing("Activité 1 : Acquisition", 30, ("Présentation", "Pose les questions.", "Répondent."),
                           ("Production", "Fait produire.", "Produisent."))
    labels = {"Pose les questions.": "Présentation", "Fait produire.": "Production", "Fait rappeler le dialogue.": "Rappel"}
    consolidation_l2 = printing("Activité 2 : Consolidation", 15, ("Rappel", "Fait rappeler le dialogue.", "Rappellent."))
    both = refer("Activité 1 : Acquisition et Consolidation", 30,
                 "E suit la démarche pour la leçon de Langage L1, Activité : Acquisition et Consolidation, en se référant au contenu ci-dessus.")
    one = refer("Activité 1 : Acquisition", 30,
                "E suit la démarche pour la leçon de Langage L1, Activité : Acquisition, en se référant au contenu ci-dessus.")

    def day(tab, *sessions):
        return {"tab_label": tab, "day": tab.split(" | ")[1], "home_activities": None, "sessions": [
            {"subject": subject, "session_badge": badge, "contents": [{"content_pulaar": content}], "activities": [activity]}
            for subject, badge, content, activity in sessions]}

    value = {"lesson_days": [
        day("Semaine 1 | Jour 1 | Leçon 1", ("Langage L1", "Séance 1", "Dialogue du jour 1", acquisition),
            ("Langage L2", "Séance 1", "Dialogue d'Anne Marie", consolidation_l2)),
        day("Semaine 1 | Jour 2 | Leçon 1", ("Langage L1", "Séance 2", "Dialogue du jour 2", both)),
        # A period starts: Acquisition is printed in full again, and the next refer-back follows that.
        day("Semaine 9 | Jour 1 | Leçon 22", ("Langage L1", "Séance 1", "Dialogue du jour 3", acquisition)),
        day("Semaine 9 | Jour 2 | Leçon 22", ("Langage L1", "Séance 2", "Dialogue du jour 4", one)),
    ]}
    domain = {"value": value, "strings": [{"pointer": "/lesson_days/0/sessions/0", "citations": [{"pages": [6]}], "plain": None}]}

    def node(node_id, label, description, provenance, pointer=None, **extra):
        metadata = {"provenance": provenance, **extra.pop("metadata", {})}
        if pointer:
            metadata["source"] = {"pointer": pointer, "pages": [6]}
        return {"id": node_id, "labels": [label], "properties": {"description": description, "metadata": metadata, **extra}}

    def edge(kind, start, end):
        return {"id": f"{kind}-{start}-{end}", "type": kind, "start": start, "end": end, "properties": {}}

    def seance(node_id, pointer, discipline, minutes, routines, content):
        return node(node_id, "Activity", discipline, "quoted-from-guide", pointer, content=content, timeRequired=f"PT{minutes}M",
                    metadata={"sessionKind": "lesson", "discipline": discipline,
                              "activities": [{"number": 1, "minutes": minutes, "routines": routines}]})

    def routine(node_id, name, discipline, activity, pointer, seance_pointer, example, rows):
        nodes = [node(node_id, "InstructionalRoutine", name, "quoted-from-guide", pointer,
                      metadata={"discipline": discipline, "activity": activity,
                                "exampleContent": {"text": example, "source": {"pointer": seance_pointer + "/contents"}}})]
        for row, text in enumerate(rows):
            nodes.append(node(f"{node_id}-{row + 1}", "InstructionalRoutine", f"{labels[text]}\nRôle de l'E : {text}", "quoted-from-guide",
                              f"{pointer}/tables/0/rows/{row}", position=row + 1, metadata={"phase": "2 Présentation / Découverte (Je fais)"}))
        return nodes

    L1_W1, L2_W1, L1_W9 = "Langage L1 – Acquisition (Semaine 1)", "Langage L2 – Consolidation (Semaine 1)", "Langage L1 – Acquisition (Semaine 9)"
    sources = {"r1": "/lesson_days/0/sessions/0", "r2": "/lesson_days/0/sessions/1", "r3": "/lesson_days/2/sessions/0"}

    def build(day_two=(L1_W1,), day_four=(L1_W9,)):
        nodes = [
            node("course", "Course", "Lecture CI", "inferred-from-guide"),
            node("week", "LessonGrouping", "Semaine", "inferred-from-guide"),
            node("os", "StandardsFrameworkItem", "OS", "inferred-from-guide"),
            *[node(f"d{index}", "Lesson", value["lesson_days"][index]["day"], "quoted-from-guide", f"/lesson_days/{index}") for index in range(4)],
            seance("s1", "/lesson_days/0/sessions/0", "Langage L1", 30, [L1_W1], "Dialogue du jour 1"),
            seance("s2", "/lesson_days/0/sessions/1", "Langage L2", 15, [L2_W1], "Dialogue d'Anne Marie"),
            seance("s3", "/lesson_days/1/sessions/0", "Langage L1", 30, list(day_two), "Dialogue du jour 2"),
            seance("s4", "/lesson_days/2/sessions/0", "Langage L1", 30, [L1_W9], "Dialogue du jour 3"),
            seance("s5", "/lesson_days/3/sessions/0", "Langage L1", 30, list(day_four), "Dialogue du jour 4"),
            *routine("r1", L1_W1, "Langage L1", "Acquisition", sources["r1"] + "/activities/0", sources["r1"],
                     "Dialogue du jour 1", ["Pose les questions.", "Fait produire."]),
            *routine("r2", L2_W1, "Langage L2", "Consolidation", sources["r2"] + "/activities/0", sources["r2"],
                     "Dialogue d'Anne Marie", ["Fait rappeler le dialogue."]),
            *routine("r3", L1_W9, "Langage L1", "Acquisition", sources["r3"] + "/activities/0", sources["r3"],
                     "Dialogue du jour 3", ["Pose les questions.", "Fait produire."]),
            node("doc", "TeachingLearningMaterial", "Fiches de leçon", "document"),
            node("fmt", "Formatter", "Fiche pédagogique", "document"),
            node("spec", "FormatterSpec", "Déroulement", "document", content="Les étapes sont celles de la routine."),
            *[node(f"sec{index}", "DocumentSection", f"Section {index}", "document") for index in range(1, 6)],
        ]
        by_name = {L1_W1: "r1", L2_W1: "r2", L1_W9: "r3"}
        edges = [edge("covers", "doc", "course"), edge("hasPart", "doc", "fmt"), edge("hasPart", "fmt", "spec"),
                 *[edge("hasPart", "week", f"d{index}") for index in range(4)],
                 edge("hasPart", "r1", "r1-1"), edge("hasPart", "r1", "r1-2"), edge("hasPart", "r2", "r2-1"),
                 edge("hasPart", "r3", "r3-1"), edge("hasPart", "r3", "r3-2"),
                 edge("usesRoutine", "s1", "r1"), edge("usesRoutine", "s2", "r2"), edge("usesRoutine", "s4", "r3")]
        edges += [edge("usesRoutine", "s3", by_name[name]) for name in day_two]
        edges += [edge("usesRoutine", "s5", by_name[name]) for name in day_four]
        for index, (seance_id, day_id) in enumerate([("s1", "d0"), ("s2", "d0"), ("s3", "d1"), ("s4", "d2"), ("s5", "d3")], start=1):
            edges += [edge("hasPart", day_id, seance_id), edge("hasPart", "doc", f"sec{index}"),
                      edge("covers", f"sec{index}", seance_id), edge("hasEducationalAlignment", seance_id, "os")]
        return {"nodes": nodes, "relationships": edges}

    def run(graph):
        audit = Audit(Graph(graph), Guide(domain, 1))
        audit.run()
        return {check_id: failures for check_id, _, _, failures, _ in audit.results}, audit

    def caught(graph, check_id, words):
        found, _ = run(graph)
        assert any(words in failure for failure in found[check_id]), (check_id, words, found[check_id])

    _, audit = run(build())
    assert audit.blocking_failures == 0, report(audit, Guide(domain, 1), "good", "domain")

    caught(build(day_two=(L2_W1,)), "R4", "a Langage L2 routine, where the guide says Langage L1")
    caught(build(day_four=(L1_W1,)), "R4", "the latest printing before it is Semaine 9 | Jour 1")
    caught(build(day_two=()), "R4", "names « Acquisition » (Langage L1)")

    rewritten = build()
    next(n for n in rewritten["nodes"] if n["id"] == "s3")["properties"]["content"] = "Dialogue du jour 2\nLe maître explique le dialogue."
    caught(rewritten, "V1", "not the guide's words")

    invented_step = build()
    next(n for n in invented_step["nodes"] if n["id"] == "r1-1")["properties"]["description"] = "Le maître accueille les élèves.\nPose les questions."
    caught(invented_step, "V1", "not the guide's words")

    shortened = build()
    shortened["nodes"] = [n for n in shortened["nodes"] if n["id"] != "r1-2"]
    shortened["relationships"] = [e for e in shortened["relationships"] if e["end"] != "r1-2"]
    caught(shortened, "R2", "no step quotes /tables/0/rows/1")

    no_fiches = build()
    for n in no_fiches["nodes"]:
        if n["labels"] == ["Activity"]:
            n["properties"]["metadata"]["sessionKind"] = "integration"
    caught(no_fiches, "C1", "its day makes it 'lesson'")

    missing = build()
    missing["nodes"] = [n for n in missing["nodes"] if n["id"] != "s3"]
    missing["relationships"] = [e for e in missing["relationships"] if "s3" not in (e["start"], e["end"])]
    caught(missing, "C1", "0 séance nodes")
    print("self-test passed: a borrowed routine, an older printing, a dropped démarche, rewritten text, an invented step, "
          "a dropped step, séances hidden as integration and a missing séance are all caught")


def main(argv):
    if "--self-test" in argv:
        self_test()
        return 0
    page_offset = 1
    if "--page-offset" in argv:
        at = argv.index("--page-offset")
        page_offset = int(argv[at + 1])
        argv = argv[:at] + argv[at + 2:]
    if len(argv) < 2:
        print(__doc__)
        return 2
    graph_path, domain_path = argv[0], argv[1]
    audit, guide = audit_files(graph_path, domain_path, page_offset)
    text = report(audit, guide, graph_path, domain_path)
    if len(argv) > 2:
        open(argv[2], "w", encoding="utf-8").write(text)
        print(f"wrote {argv[2]}: {audit.blocking_failures} blocking failure(s)")
    else:
        print(text)
    return 1 if audit.blocking_failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
