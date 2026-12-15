"""Compare our graph with a pydelity domain.json built on the lesson_day → session schema.

That schema (used by a colleague on CI reading Pulaar, tome 1) reads the guide day by day:
each lesson_day holds sessions (subject, badge, planning, contents, activities → steps) and
the day's home activities. Every string it copies carries the PDF page it was read from.

For each day it checks, against our graph:
  - structure: the same séances, in the same order (matched on their discipline heading);
  - text: the same words in each séance (order ignored, so a table read column-wise still matches);
  - durations: the same minutes for each numbered activity;
  - routines: each « suit la démarche pour … » sentence has a routine linked to its séance.

Writes one CSV row per disagreement, with a column for a person to say whose mistake it is.

    python3 -I scripts/audit/compare-colleague-domain.py <graph.json> <edition> <domain.json> <guide.pdf> <out.csv>
"""

import collections
import csv
import difflib
import importlib.util
import json
import pathlib
import re
import subprocess
import sys

HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("shared", HERE / "compare-pydelity.py")
shared = importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)



# ---------- reading the colleague's domain.json ----------

def number_in(text):
    found = re.search(r"\d+", text or "")
    return int(found.group()) if found else None


def day_key(lesson_day):
    """(week, day) — an integration week has no numbered day, so it is keyed day None."""
    return number_in(lesson_day["week"]), number_in(lesson_day["day"])


def page_of_pointer(domain):
    """{JSON pointer: [printed pages]} from the citations pydelity keeps for strings and objects."""
    pages = {}
    for entry in domain["strings"] + domain["objects"]:
        cited = [page + 1 for citation in entry.get("citations") or [] for page in citation["pages"]]
        if entry.get("pointer") and cited:
            pages[entry["pointer"]] = cited
    return pages


def copied_strings(node, pointer):
    """Every string pydelity copied from the page under `node`, with its JSON pointer.
    A picture's `description` is left out: the model wrote it, the guide did not print it."""
    if isinstance(node, str):
        yield pointer, node
    elif isinstance(node, list):
        for index, child in enumerate(node):
            yield from copied_strings(child, f"{pointer}/{index}")
    elif isinstance(node, dict):
        for key, child in node.items():
            if key in ("description", "logo_description"):
                continue
            yield from copied_strings(child, f"{pointer}/{key}")


def pages_under(pointer, pages):
    """The printed pages cited for a pointer or anything below it."""
    return sorted({page for cited_pointer, cited in pages.items()
                   if cited_pointer == pointer or cited_pointer.startswith(pointer + "/") for page in cited})


def load_colleague_days(domain_path):
    """{(week, day): {"lesson": str, "seances": [{"discipline", "text", "pages", "durations"}]}}"""
    domain = json.load(open(domain_path))
    pages = page_of_pointer(domain)

    def seance(node, pointer, discipline, durations):
        return {
            "discipline": discipline,
            "text": "\n".join(text for _, text in copied_strings(node, pointer)),
            "pages": pages_under(pointer, pages),
            "durations": durations,
        }

    days = {}
    for day_index, lesson_day in enumerate(domain["value"]["lesson_days"]):
        day_pointer = f"/lesson_days/{day_index}"
        seances = [
            seance(session, f"{day_pointer}/sessions/{index}", session["subject"] or "",
                   [number_in(activity["duration"]) for activity in session["activities"]])
            for index, session in enumerate(lesson_day["sessions"])
        ]
        home = lesson_day["home_activities"]
        if home:
            seances.append(seance(home, f"{day_pointer}/home_activities",
                                  home["heading"] or "Activités pour la maison", []))
        days[day_key(lesson_day)] = {
            "lesson": lesson_day["lesson"],
            "seances": seances,
            # Text that belongs to the day but to no séance; kept for a person, never compared.
            "loose_text": [text for _, text in copied_strings(lesson_day["other_text"], day_pointer)],
        }
    return days


# ---------- reading our graph ----------

def load_our_days(graph_path, edition):
    days = {}
    for (week, lesson, day), seances in shared.load_graph_seances(graph_path, edition, 1, 99).items():
        for seance in seances:
            # Our graph keeps the printed heading in the séance's title, apart from its text.
            heading = seance["discipline"] + (f" Séance {seance['seance_number']}" if seance["seance_number"] else "")
            seance["text"] = heading + "\n" + seance["text"]
        days[(week, day)] = {"lesson": lesson, "seances": seances}
    return days


# ---------- comparing ----------

def discipline_key(heading):
    heading = shared.normalized(heading or "").lower()
    heading = re.sub(r"\(suite\)|séance \d+|[–\-:]", " ", heading)
    return re.sub(r"\s+", " ", heading).strip()


def routine_sentences(text):
    flat = re.sub(r"\s+", " ", shared.normalized(text))
    return re.findall(r"suit la démarche (?:pour|de) (.*?)(?: avec le contenu| en se référant|\.|$)", flat)


def routine_matches(sentence, linked_routines):
    """Does one routine linked to the séance carry the words the guide's sentence names?"""
    def simple(text):
        return re.sub(r"[’']", " ", shared.normalized(text)).lower()
    sentence = simple(sentence)
    named_language = re.search(r"\bl([12])\b", sentence)
    words = [w for w in re.findall(r"\w+", sentence)
             if len(w) > 3 and w not in {"leçon", "leçons", "activité", "activités", "pour", "dicter", "suivants"}]
    for routine in linked_routines:
        routine = simple(routine)
        if named_language and f"l{named_language.group(1)}" not in routine:
            continue
        if any(word in routine for word in words) or ("dicter" in sentence and "dictée" in routine):
            return True
    return False


# Pulaar's hooked letters. A reading that drops the hook (ɗ → d) is told apart from a real
# difference, because the PDF's own text layer — and the printed page — carry the hook.
HOOKS = str.maketrans("ɓɗƴƁƊƳ", "bdyBDY")
# Words that differ only in how the two readings print a heading or a page pointer.
HEADING_NOISE = {"suite", "p"}


def without_noise(words):
    return [w for w in words if w.split("×")[0] not in HEADING_NOISE and not w.split("×")[0].isdigit()]


def compare_seances(where, ours, theirs):
    label = ours["discipline"]
    pages = theirs["pages"]

    our_minutes = [activity.get("minutes") for activity in ours["activities"]]
    their_minutes = theirs["durations"]
    if their_minutes and our_minutes and our_minutes != their_minutes:
        yield shared.row(where, label, "activity minutes", our_minutes, their_minutes, pages)

    for sentence in routine_sentences(theirs["text"]):
        if not routine_matches(sentence, ours["routine"] or []):
            yield shared.row(where, label, "routine link",
                             ", ".join(ours["routine"] or []) or "no routine linked",
                             f"guide says: suit la démarche pour {sentence}", pages)


def text_layer_words(pdf_path, pages, cache={}):
    """The words of the PDF's own text layer on these printed pages (poppler's pdftotext): a third
    reading, made by neither the converter (pdfplumber) nor pydelity (a model reading the image)."""
    counts = collections.Counter()
    for page in pages:
        if page not in cache:
            text = subprocess.run(["pdftotext", "-f", str(page), "-l", str(page), "-raw", pdf_path, "-"],
                                  capture_output=True, text=True, check=True).stdout
            cache[page] = collections.Counter(re.findall(r"[^\W_]+", shared.normalized(text)))
        counts += cache[page]
    return counts


def who_the_page_backs(word, ours, theirs, page_words):
    """Settle one word the readings disagree on by the text layer's count on the same pages."""
    on_page = page_words[word]
    if ours > theirs:
        return "graph" if on_page >= ours else ("pydelity" if on_page <= theirs else "unclear")
    return "pydelity" if on_page >= theirs else ("graph" if on_page <= ours else "unclear")


def compare_day_words(where, ours, theirs):
    our_words = collections.Counter(re.findall(r"[^\W_]+", shared.normalized("\n".join(s["text"] for s in ours["seances"]))))
    their_words = collections.Counter(re.findall(r"[^\W_]+", shared.normalized("\n".join(s["text"] for s in theirs["seances"]))))
    pages = sorted({p for s in theirs["seances"] for p in s["pages"]} | {p for s in ours["seances"] for p in s.get("pages") or []})
    page_words = text_layer_words(PDF_PATH, pages)
    backed = collections.defaultdict(list)
    for word in sorted(set(our_words) | set(their_words)):
        if our_words[word] == their_words[word] or word in HEADING_NOISE or word.isdigit():
            continue
        side = who_the_page_backs(word, our_words[word], their_words[word], page_words)
        if side == "pydelity" and word.translate(HOOKS) != word and our_words[word] < their_words[word]:
            side = "pydelity"
        backed[side].append(f"{word} (graph {our_words[word]}, pydelity {their_words[word]}, page {page_words[word]})")
    for side, words in backed.items():
        yield shared.row(where, "", f"words — the PDF text layer sides with {side}",
                         "", "; ".join(words), pages)


def compare_day(where, ours, theirs):
    if ours["lesson"] != number_in(theirs["lesson"]):
        yield shared.row(where, "", "lesson number", ours["lesson"], theirs["lesson"], [])

    our_keys = [discipline_key(s["discipline"]) for s in ours["seances"]]
    their_keys = [discipline_key(s["discipline"]) for s in theirs["seances"]]
    matcher = difflib.SequenceMatcher(a=our_keys, b=their_keys, autojunk=False)
    for tag, a0, a1, b0, b1 in matcher.get_opcodes():
        pairs = list(zip(range(a0, a1), range(b0, b1))) if tag in ("equal", "replace") and a1 - a0 == b1 - b0 else []
        for a, b in pairs:
            if tag == "replace":
                yield shared.row(where, ours["seances"][a]["discipline"], "séance heading",
                                 ours["seances"][a]["discipline"], theirs["seances"][b]["discipline"],
                                 theirs["seances"][b]["pages"])
            yield from compare_seances(where, ours["seances"][a], theirs["seances"][b])
        if not pairs and tag != "equal":
            pages = sorted({p for s in theirs["seances"][b0:b1] for p in s["pages"]})
            yield shared.row(where, "", f"séances ({tag})",
                             " | ".join(s["discipline"] for s in ours["seances"][a0:a1]) or "—",
                             " | ".join(s["discipline"] for s in theirs["seances"][b0:b1]) or "—", pages)

    yield from compare_day_words(where, ours, theirs)


PDF_PATH = None


def main(graph_path, edition, domain_path, pdf_path, out_path):
    global PDF_PATH
    PDF_PATH = pdf_path
    ours = load_our_days(graph_path, edition)
    theirs = load_colleague_days(domain_path)
    rows = []
    # Compare only the weeks pydelity read (one tome); our graph holds the whole year.
    weeks_read = {week for week, _ in theirs}
    ours = {key: day for key, day in ours.items() if key[0] in weeks_read}
    for key in sorted(set(ours) | set(theirs), key=lambda k: (k[0], k[1] or 0)):
        week, day = key
        where = f"Semaine {week} · Jour {day}" if day else f"Semaine {week} · intégration"
        if key not in ours:
            rows.append(shared.row(where, "", "day", "missing from graph", theirs[key]["lesson"], []))
            continue
        if key not in theirs:
            rows.append(shared.row(where, "", "day", f"Leçon {ours[key]['lesson']}", "missing from pydelity", []))
            continue
        where += f" · Leçon {ours[key]['lesson']}"
        rows.extend(compare_day(where, ours[key], theirs[key]))
    with open(out_path, "w", newline="") as out:
        writer = csv.DictWriter(out, fieldnames=list(rows[0]) if rows else ["where"])
        writer.writeheader()
        writer.writerows(rows)
    seances = sum(len(day["seances"]) for day in ours.values())
    print(f"{len(ours)} days / {seances} séances in the graph, {len(theirs)} days in pydelity's reading; "
          f"{len(rows)} disagreements → {out_path}")


if __name__ == "__main__":
    main(*sys.argv[1:])
