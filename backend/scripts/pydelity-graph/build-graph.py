"""Build a CI reading knowledge graph from pydelity's reading of a teacher's guide.

Follows BUILD_PROMPT.md (same folder): every rule below is code, so the graph can be rebuilt from a
new pydelity run and checked by audit-graph.py. The script never writes curriculum text of its own:
a node's text is either quoted from pydelity's `value` tree (and points back at it), or the node is
marked as inferred (a strand, the Course's title) or as part of the fiche document.

The guide comes in tomes that pydelity reads one by one. A séance in tome 2 may follow a démarche
printed in tome 1, and the audit reads one domain.json, so the tomes are first MERGED into one
domain.json: tome 2's lesson days follow tome 1's, and every pointer into tome 2 is renumbered.
Each node keeps its tome and its pointer into that tome's own file (`metadata.source.tome`,
`tomePointer`).

  python3 -I build-graph.py --edition Pulaar --namespace senegal/ci/reading \\
      --tome 1 <pydelity tome-1 folder> --tome 2 <pydelity tome-2 folder> \\
      [--corrections <corrections.json>] \
      --merged-domain <where to write the merged domain.json> --out <output folder>

Writes <out>/knowledge_graph.json and <out>/BUILD_REPORT.md. Python 3.9, standard library only.
"""

import argparse
import json
import os
import re
import unicodedata
import uuid
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
FICHE_TEMPLATE = os.path.normpath(os.path.join(HERE, "..", "audit", "fiche", "FICHE_FORMAT.md"))
PYDELITY_VERSION_FALLBACK = "unknown"

# ─── Phases ───────────────────────────────────────────────────────────────────

PHASE_1 = "1 Mise en train / Révision"
PHASE_2 = "2 Présentation / Découverte (Je fais)"
PHASE_3 = "3 Pratique guidée (Nous faisons)"
PHASE_4 = "4 Pratique autonome (Tu fais)"
PHASE_5 = "5 Évaluation / Contrôle"

# The one place a printed step label becomes a template phase. A label is read in French (the part
# after its last "/", "Hito ardinteengo/ Phonétique préventive" → "Phonétique préventive"), without
# its "Étape 2 :" or "Phase 3 :" number, case, accents and hyphens ignored, and matched from the
# start against these patterns, first match wins. A label no pattern matches gets no phase and is
# listed for the experts: never guess one. Agreed with the team on 2026-12-15.
PHASE_TABLE = [
    # 1 Mise en train / Révision
    (r"phonetique preventive", PHASE_1),
    (r"rappel de la structure", PHASE_1),
    (r"rappel du dialogue", PHASE_1),
    (r"rappel des dialogues et des structures", PHASE_1),
    (r"bref rappel de la situation", PHASE_1),
    (r"revision$", PHASE_1),
    (r"controler le travail de maison", PHASE_1),
    (r"reciter les lettres de l.alphabet", PHASE_1),
    (r"chanson de l.alphabet", PHASE_1),
    (r"chanter des lettres minuscules", PHASE_1),
    (r"partage de l.objectif de la remediation", PHASE_1),
    (r"mise en situation", PHASE_1),
    (r"prealables?$", PHASE_1),  # tome 2: presents the séance's objective, like « partage de l'objectif »
    # 2 Présentation / Découverte (Je fais)
    (r"je fais", PHASE_2),
    (r"presentation et lecture des nouvelles lettres", PHASE_2),
    (r"presentation", PHASE_2),
    (r"presenter ", PHASE_2),
    (r"verification de la comprehension", PHASE_2),
    (r"rappel des enonces en l1 et production des enonces equivalents en l2", PHASE_2),
    (r"oralisation de toute la chanson", PHASE_2),
    (r"lecture des lettres", PHASE_2),
    (r"lire la lettre", PHASE_2),
    (r"donner un modele de lecture", PHASE_2),
    (r"decouvrir ", PHASE_2),
    (r"lire l.image", PHASE_2),
    (r"lire le titre et l.image", PHASE_2),
    (r"ecouter ", PHASE_2),
    (r"lire les mots de vocabulaire", PHASE_2),
    (r"lecture du texte et acquisition globale", PHASE_4),  # dictée à l'adulte: comes last
    (r"lecture du texte", PHASE_2),
    (r"de l.oral a l.ecrit", PHASE_2),
    (r"activite libre", PHASE_2),
    # 3 Pratique guidée (Nous faisons)
    (r"nous faisons", PHASE_3),
    (r"recherche d.enonces", PHASE_3),
    (r"explication des structures", PHASE_3),
    (r"conjugaison dialoguee", PHASE_3),
    (r"fixation des notions", PHASE_3),
    (r"reemploi dirige", PHASE_3),
    (r"production dirigee", PHASE_3),
    (r"production martyre?$", PHASE_3),  # printed both « martyr » and « martyre »
    (r"mise en texte", PHASE_3),
    (r"comprehension", PHASE_3),
    (r"comprendre le texte", PHASE_3),
    (r"travailler la comprehension", PHASE_3),
    (r"apprentissage", PHASE_3),
    (r"consolidation", PHASE_3),
    (r"essai de classification", PHASE_3),
    (r"classification selon", PHASE_3),
    (r"identification ", PHASE_3),
    (r"faire des exercices avec des etiquettes", PHASE_3),
    (r"construire et lire ", PHASE_3),
    (r"lire des ", PHASE_3),
    (r"lire le texte", PHASE_3),
    (r"travailler sur les lettres", PHASE_3),
    (r"compter des syllabes", PHASE_3),
    (r"unir des syllabes", PHASE_3),
    (r"definir et utiliser les mots", PHASE_3),
    (r"s.entrainer sur les habiletes", PHASE_3),
    (r"activite dirigee?", PHASE_3),
    (r"de l.ecrit a l.oral", PHASE_3),
    (r"aller a une page", PHASE_3),
    (r"ouvrir et fermer", PHASE_3),
    (r"la (premiere|premier|derniere|dernier) (phrase|mot|page)", PHASE_3),
    (r"ecrire ", PHASE_3),
    (r"copier ", PHASE_3),  # tome 2 Écriture « Copier une phrase », beside « Écrire les mots référents »
    (r"correction", PHASE_3),
    # 4 Pratique autonome (Tu fais)
    (r"tu fais", PHASE_4),
    (r"production (\(jeu\) )?de dialogues", PHASE_4),
    (r"reemploi libre", PHASE_4),
    (r"production autonome", PHASE_4),
    (r"production$", PHASE_4),
    (r"lecture$", PHASE_4),
    (r"entrainement", PHASE_4),
    (r"renforcement", PHASE_4),
    (r"relire le texte", PHASE_4),
    (r"synthese", PHASE_4),
    # 5 Évaluation / Contrôle
    (r"phonetique corrective", PHASE_5),
    (r"evaluation", PHASE_5),
]

# The columns of a Je fais / Nous faisons / Tu fais table: each cell is a step of its own.
GRADUAL_RELEASE = {"je fais": PHASE_2, "nous faisons": PHASE_3, "tu fais": PHASE_4}

# ─── What the guide's sentences say (the same patterns the audit reads) ───────

REFERS_BACK = re.compile(r"\b(?:E suit|En suivant|E utilise) (?:la|les) démarches?\b", re.I)
NAMED_DEMARCHES = re.compile(r"Activités?\s*:\s*(.+?)(?:,|\.|\s+en se r|\s+avec|$)", re.I)
NAMED_DISCIPLINE = re.compile(r"démarches? (?:pour|de) (?:la|les) leçons? de ([^,:.]+?\bL[12])\b", re.I)
CONTENT_FROM = re.compile(r"contenu de la Semaine\s*(\d+)\s*[,:]?\s*Jour\s*(\d+)(?:[^.]*?pages?\s*(\d+))?", re.I)

# A free-prose refer-back ("E suit la démarche pour l'apprentissage de lettres avec…") names its
# démarche in words. Each rule reads the words after "démarche" and says which printed activity
# names they mean. `only_one` means: the démarche of the discipline itself (« la récitation L1 »,
# « la leçon d'écriture »), which resolves only when that discipline has printed exactly one
# démarche in full. `day` pins the printing the sentence locates (« comme pour la Semaine 1 Jour 2 »).
FREE_PROSE = [
    (r"compréhension à l.audition", {"names": r"^compréhension à l.audition"}),
    (r"apprentissage de(?:s)? (?:nouvelles )?lettres", {"names": r"^apprentissage de nouvelles lettres"}),
    (r"construction et lecture de mots", {"names": r"^construction et lecture de mots"}),
    (r"dicter les mots", {"names": r"^dictée$"}),
    (r"lecture (?:et compréhension )?de petits textes", {"names": r"^lecture et compréhension de petits textes"}),
    (r"remédiation systématique", {"names": r"^remédiation systématique"}),
    (r"dictée à l.adulte", {"names": r"dictée à l.adulte"}),
    (r"leçon d.écriture", {"only_one": True}),
    (r"récitation", {"only_one": True}),
    (r"leçon de langage l[12]\s*:\s*révision", {"names": r"^révision$"}),
    (r"manipuler (?:les|des) syllabes", {"names": r"^manipuler des syllabes"}),
    (r"repérer des syllabes identiques et différentes", {"names": r"^repérer des syllabes identiques et différentes"}),
    (r"chanter des comptines comme pour la semaine\s*(\d+)\s*:?\s*jour\s*(\d+)", {"names": r"comptines", "day": True}),
]

# A refer-back that says where its démarche is printed (« E suit la démarche de la semaine 1, jour 2
# pour l'acquisition globale des mots », « …du jour 5 de la semaine 1… ») follows the printing on
# that day, in the séance's own discipline, whose name the remaining words give. That printing,
# not the latest one of the same name: the guide's own pointer decides (decided 2026-12-16).
PINNED_DAY = [re.compile(r"semaine\s*(?P<week>\d+)\s*[,:]?\s*(?:et\s+)?(?:au\s+)?jour\s*(?P<day>\d+)"),
              re.compile(r"jour\s*(?P<day>\d+)\s*(?:de\s+la\s+)?semaine\s*(?P<week>\d+)")]
# Words that name no démarche: articles, the sentence's own frame, and the discipline itself.
PINNED_FILLER = set("""a au aux avec ce ces cette ci comme contenu contenus d dans de des dessous dessus du e en et jour l
    la le les lecon lecons leur leurs meme page par pour sa se semaine seance ses son suit suivant suivante sur un une
    utilise demarche demarches activite activites""".split())
DISCIPLINE_WORDS = {"lecture", "langage", "ecriture", "production", "ecrit", "ecrits", "poesie", "recitation"}


def pinned_day(sentence):
    """(week, day) a refer-back names as where its démarche is printed, or None."""
    for pattern in PINNED_DAY:
        found = pattern.search(bare(sentence))
        if found:
            return int(found.group("week")), int(found.group("day"))
    return None


def demarche_words(sentence):
    """The words of a pinned refer-back that name its démarche: what follows « démarche », with the
    week and day, the content it brings (« avec le contenu… ») and filler words taken out."""
    text = bare(sentence).split("demarche", 1)[-1]
    for pattern in PINNED_DAY:
        text = pattern.sub(" ", text)
    text = re.split(r"\b(?:avec|en se|en vous|en utilisant)\b|\bpour (?:le|les) contenus?\b", text)[0]
    return content_words(text)


def content_words(text):
    """The meaning-bearing words of a name, singular: « Acquisition globale de mots » → {acquisition, globale, mot}."""
    words = re.findall(r"[a-z]+", bare(text))
    return {re.sub(r"(?<=..)[sx]$", "", word) for word in words if word not in PINNED_FILLER and len(word) > 1}


# Page furniture pydelity keeps in `other_text`: not part of what a séance prints.
FURNITURE = {"page_number", "running_footer", "lesson_tab", "repeated_lesson_tab", "page_furniture"}

ATTRIBUTION = {
    "academicSubject": "Langue et Communication",
    "author": "Ministère de l’Éducation nationale",
    "license": "All rights reserved (source PDF)",
    "provider": "IDinsight | Learning Commons",
    "inLanguage": "fr",
}

# ─── Text helpers ─────────────────────────────────────────────────────────────


def normalize(text):
    text = unicodedata.normalize("NFC", text if isinstance(text, str) else "")
    text = text.replace("’", "'").replace(" ", " ")
    return re.sub(r"\s+", " ", text).strip()


def key(text):
    return normalize(text).casefold()


def bare(text):
    """For matching only: no accents, no case, no hyphens or odd spacing ("communi-cation")."""
    text = unicodedata.normalize("NFD", key(text))
    text = "".join(char for char in text if unicodedata.category(char) != "Mn")
    text = re.sub(r"-\s*", "", text)
    return re.sub(r"\s+", " ", text).strip()


def discipline_of(subject):
    """"Lecture L1 : Révision" → "Lecture L1"; with no L1/L2, the part before " : "."""
    subject = normalize(subject)
    with_language = re.match(r"^(.*?\bL[12])\b", subject)
    return with_language.group(1) if with_language else subject.split(" : ")[0]


def routine_discipline(discipline):
    """A routine's name is "<discipline> – <activity>", so its discipline may not hold " – " itself:
    "Poésie – Récitation L1" → "Récitation L1" (the audit matches disciplines by their ending)."""
    return discipline.split(" – ")[-1]


def language_of(discipline):
    found = re.search(r"\bL([12])\b", discipline or "")
    return found.group(1) if found else None


def same_discipline(first, second):
    # Seereer prints « Poésie - Récitation L1 » with a hyphen on one page and an en dash on the next.
    first, second = (key(text).replace(" - ", " – ") for text in (first, second))
    return bool(first and second) and (first.endswith(second) or second.endswith(first))


def activity_name(title):
    """"Activité 1 : Acquisition" → "Acquisition"."""
    return normalize(re.sub(r"^Activit[ée]s?\s*\d*\s*:\s*", "", normalize(title), flags=re.I))


def name_keys(name):
    """A name answers to its whole text and, when bilingual ("Fido mawɗo / Dictée à l'adulte L1"), its last half."""
    return {key(name), key((name or "").split("/")[-1])} - {""}


def minutes_in(duration):
    found = re.search(r"(\d+)\s*min", duration or "")
    return int(found.group(1)) if found else None


def number_in(text):
    found = re.search(r"\d+", text or "")
    return int(found.group(0)) if found else None


def order(pointer):
    return tuple(int(number) for number in re.findall(r"\d+", pointer or ""))


def phase_of(label):
    """The template phase of a printed step label, or None (see PHASE_TABLE)."""
    text = normalize(label)
    text = re.sub(r"^(?:[ÉE]tape|Phase)\s*\d+\s*:?\s*", "", text, flags=re.I)
    french = [part for part in text.split("/") if re.search(r"[A-Za-zÀ-ÿ]", part)]
    text = bare(french[-1] if french else text).strip(" :.-•")
    for pattern, phase in PHASE_TABLE:
        if re.match(pattern, text):
            return phase
    # A bilingual label printed without its « / » ("Hito peewnitgol Phonétique corrective"): the
    # French label is then found inside it. Prose (a row continued from the page before) has none.
    if len(text) <= 120:
        for pattern, phase in PHASE_TABLE:
            if re.search(r"\b" + pattern.rstrip("$") + r"\b", text) and " " in pattern.strip():
                return phase
    return None


def lines_of(text):
    return [line for line in (text or "").split("\n") if normalize(line)]


# ─── Ids ──────────────────────────────────────────────────────────────────────

SALT = uuid.UUID("6b1f3c2e-9d4a-5e7b-8c1d-2f3a4b5c6d7e")


def stable_id(*parts):
    return str(uuid.uuid5(SALT, "|".join(str(part) for part in parts)))


# ─── Reading and merging the tomes ────────────────────────────────────────────


class Tome:
    """One tome as pydelity read it: its value tree, its strings, its page numbering. A corrections
    file, when given, is applied before anything else reads the tome (see `apply_corrections`)."""

    def __init__(self, number, folder, corrections=None):
        self.number = number
        self.domain = json.load(open(os.path.join(folder, "domain.json"), encoding="utf-8"))
        self.document = json.load(open(os.path.join(folder, "document.json"), encoding="utf-8"))
        self.value = self.domain["value"]
        self.issues = self.domain.get("issues") or []
        self.page_ranges = (((self.document.get("assembly") or {}).get("inputs") or {}).get("profile") or {}).get(
            "page_numbering") or []
        self.corrections = apply_corrections(self, corrections) if corrections else []
        self.corrected_pointers = {pointer for correction in self.corrections for pointer in correction["placed"]}
        self.index_strings()

    def index_strings(self):
        # pointer → every page index its strings (or their descendants') are cited on
        self.pages = defaultdict(set)
        # pointer → its earliest printed place (page, unit): the order things were printed in
        self.place = {}
        for entry in self.domain.get("strings", []):
            pointer = entry["pointer"]
            cited, places = set(), []
            for citation in entry.get("citations", []):
                cited |= set(citation.get("pages", []))
                found = re.match(r"u-p(\d+)-(\d+)", citation.get("place") or "")
                if found:
                    places.append((int(found.group(1)), int(found.group(2))))
            parts = pointer.strip("/").split("/")
            for length in range(1, len(parts) + 1):
                ancestor = "/" + "/".join(parts[:length])
                self.pages[ancestor] |= cited
                if places:
                    earliest = min(places)
                    if ancestor not in self.place or earliest < self.place[ancestor]:
                        self.place[ancestor] = earliest

    def tab_days(self):
        """Page index → (week, day) its lesson tab prints. pydelity keeps the tab as page furniture,
        in pieces (« Semaine 3 », « Jour 4 ») or whole (« Semaine 3 Jour 4 Leçon 8 »), or as a text
        unit labelled lesson_tab. A page with no tab continues the day of the last tab before it."""
        printed = defaultdict(dict)
        tab_texts = [(item, item.get("text")) for item in self.document.get("furniture") or []]
        tab_texts += [(unit, unit.get("text")) for unit in self.document.get("units") or [] if unit.get("label") == "lesson_tab"]
        for item, text in tab_texts:
            plain = bare(text.get("plain") if isinstance(text, dict) else "")
            if not item.get("pieces"):
                continue
            for word in ("semaine", "jour"):
                found = re.search(r"\b" + word + r"\s*(\d+)", plain)
                if found:
                    printed[item["pieces"][0]["page_index"]][word] = int(found.group(1))
        days, current = {}, None
        for index in range(self.document.get("page_count") or 0):
            tab = printed.get(index) or {}
            if "semaine" in tab and "jour" in tab:
                current = (tab["semaine"], tab["jour"])
            days[index] = current
        return days

    def printed_page(self, index):
        for page_range in self.page_ranges:
            if page_range.get("first_page_index", 0) <= index <= page_range.get("last_page_index", -1):
                offset = page_range.get("offset")
                return index + offset if offset is not None else None
        return None


# ─── Corrections to pydelity's reading ────────────────────────────────────────
#
# pydelity reads every page well, but now and then files a séance under the wrong day or in no day
# at all. A corrections file lists, per tome, the moves a person checked against the PDF. It can only
# MOVE what pydelity read, never add a word: the words of the tome are counted before and after, and
# the file is refused if a single one differs. It is tied to one pydelity reading by its fingerprint,
# so a new reading must be checked again. Each correction applies to the tree as the ones before it
# left it, and names a text it `expect`s to find, so a pointer gone stale fails instead of moving the
# wrong thing.
#
#   {"move": "/lesson_days/1/sessions/0", "to": "/lesson_days/0/sessions/4"}
#       Take a list item (or a field) and put it at `to`, creating a missing container on the way.
#   {"remove_empty": "/lesson_days/10/sessions/1"}
#       Drop a list item left with no text (what remains of a séance read in two halves).
#   {"build": "/lesson_days/13/sessions/1", "session": {"subject": 0, "activities": [{"title": 9}]}}
#       Make a séance from blocks pydelity left in the tome's top-level `other_text`: a number is the
#       text of that block, and {"row": 3, "label": …, "frenchFrom": …} cuts a « Contenus » row
#       pydelity read in one piece into its printed columns (label, Pulaar, French).


class CorrectionError(Exception):
    pass


def words_in(node):
    """Every printed word under `node`. pydelity's `kind` tags name a block; they are not printed."""
    if isinstance(node, dict):
        return [word for name, child in node.items() if name != "kind" for word in words_in(child)]
    if isinstance(node, list):
        return [word for child in node for word in words_in(child)]
    return node.split() if isinstance(node, str) else []


def step_into(node, part):
    return node[int(part)] if isinstance(node, list) else node.get(part)


def locate(tree, pointer, create=False):
    """The container `pointer` ends in, and the index or field inside it. With `create`, a missing
    container on the way is made: a list when the next step is a number, a dict otherwise."""
    parts = pointer.strip("/").split("/")
    node = tree
    for part, following in zip(parts[:-1], parts[1:]):
        child = step_into(node, part)
        if child is None:
            if not create or isinstance(node, list):
                raise CorrectionError(f"{pointer}: nothing at « {part} »")
            child = node[part] = [] if following.isdigit() else {}
        node = child
    last = parts[-1]
    return node, (int(last) if isinstance(node, list) else last)


def take(tree, pointer):
    container, slot = locate(tree, pointer)
    if isinstance(container, list):
        return container.pop(slot)
    found, container[slot] = container.get(slot), None
    return found


def put(tree, pointer, item):
    container, slot = locate(tree, pointer, create=True)
    if isinstance(container, list):
        if slot > len(container):
            raise CorrectionError(f"{pointer}: the list holds only {len(container)} items")
        container.insert(slot, item)
    elif container.get(slot) is not None:
        raise CorrectionError(f"{pointer}: already holds text")
    else:
        container[slot] = item


def at(tree, pointer):
    container, slot = locate(tree, pointer)
    return container[slot] if isinstance(container, list) else container.get(slot)


def expect(correction, node):
    wanted = correction.get("expect")
    if wanted and key(wanted) not in key(" ".join(words_in(node))):
        raise CorrectionError(f"expected « {wanted} » under {correction.get('move') or correction.get('build')}; "
                              "the corrections file no longer matches this reading")


class SessionBuilder:
    """Fills a `build` template with the texts of the tome's unplaced blocks, each used once."""

    def __init__(self, blocks):
        self.blocks = blocks
        self.used = []
        self.born = []   # (container, field, the block it is cut from): the new leaves' citations

    def text(self, index, container, field):
        if index in self.used:
            raise CorrectionError(f"block {index} of other_text is used twice")
        self.used.append(index)
        self.born.append((container, field, index))
        return self.blocks[index]["text"]

    def fill(self, template):
        if isinstance(template, list):
            # A number in a list is a block that stands as one item (a table cell, a board row's cell).
            filled = []
            for item in template:
                filled.append(self.text(item, filled, len(filled)) if isinstance(item, int) else self.fill(item))
            return filled
        if not isinstance(template, dict):
            raise CorrectionError(f"a template holds {template!r}: only block numbers may stand for text")
        if "row" in template:
            return self.contents_row(template)
        filled = {}
        for field, part in template.items():
            if isinstance(part, int):
                filled[field] = self.text(part, filled, field)
            elif part is None:
                filled[field] = None
            else:
                filled[field] = self.fill(part)
        return filled

    def contents_row(self, template):
        """A « Contenus » row pydelity read as one block (« Vocabulaire L2 nom/prénom, âge. »), cut at
        the start of its printed label and of its French column. The cut pieces must give back the
        block's text word for word."""
        index = template["row"]
        whole = self.text(index, {}, None)
        self.born.pop()
        label = template["label"]
        if not whole.startswith(label):
            raise CorrectionError(f"block {index} does not start with « {label} »")
        rest = whole[len(label):].strip()
        french_from = template.get("frenchFrom")
        cut = rest.find(french_from) if french_from else len(rest)
        if cut < 0:
            raise CorrectionError(f"block {index} has no « {french_from} »")
        row = {"french_label": label, "content_pulaar": rest[:cut].strip() or None, "content_french": rest[cut:].strip() or None}
        for field in row:
            if row[field]:
                self.born.append((row, field, index))
        return row


def apply_corrections(tome, corrections):
    """Applies this tome's corrections to its value tree and re-points its strings. Returns, per
    correction, what it did and where its moved séances now sit (`placed`, tome-local pointers)."""
    planned = corrections.get(str(tome.number))
    if not planned:
        return []
    if planned.get("fingerprint") != tome.domain.get("fingerprint"):
        raise CorrectionError(f"tome {tome.number}: the corrections were checked against another pydelity reading "
                              f"({planned.get('fingerprint')}); this one is {tome.domain.get('fingerprint')}")
    value = tome.value
    words_before = Counter(words_in(value))
    # Every string remembers the container it sits in, so it can be found again after the moves.
    homes = []
    for entry in tome.domain.get("strings", []):
        container, slot = locate(value, entry["pointer"])
        leaf = container[slot] if isinstance(container, list) else None
        homes.append([entry, container, slot, leaf])
    moved, born, used_blocks = [], [], set()
    for correction in planned["corrections"]:
        if "move" in correction:
            source_container, source_slot = locate(value, correction["move"])
            item = at(value, correction["move"])
            expect(correction, item)
            put(value, correction["to"], take(value, correction["move"]))
            if isinstance(source_container, dict) and not isinstance(item, (dict, list)):
                # A text moved from one field to another: its string follows it by hand, since the
                # container it was found in stays where it was.
                target_container, target_slot = locate(value, correction["to"])
                for home in homes:
                    if home[1] is source_container and home[2] == source_slot:
                        home[1], home[2] = target_container, target_slot
            moved.append((correction, item))
        elif "remove_empty" in correction:
            item = at(value, correction["remove_empty"])
            if words_in(item):
                raise CorrectionError(f"{correction['remove_empty']} still holds text: « {' '.join(words_in(item))[:80]} »")
            take(value, correction["remove_empty"])
            moved.append((correction, None))
        elif "build" in correction:
            blocks = value.get("other_text") or []
            builder = SessionBuilder(blocks)
            # The template is a séance (`session`) or, for homework pydelity left in no day, a day's
            # `home_activities`.
            session = builder.fill(correction["session"] if "session" in correction else correction["home_activities"])
            expect(correction, session)
            put(value, correction["build"], session)
            used_blocks |= {id(blocks[index]) for index in builder.used}
            born += [(container, field, blocks[index]) for container, field, index in builder.born]
            moved.append((correction, session))
        else:
            raise CorrectionError(f"unknown correction: {correction}")
    value["other_text"] = [block for block in value.get("other_text") or [] if id(block) not in used_blocks]
    words_after = Counter(words_in(value))
    if words_after != words_before:
        lost, added = words_before - words_after, words_after - words_before
        raise CorrectionError(f"tome {tome.number}: the corrections changed the guide's words "
                              f"(lost {sorted(lost)[:10]}, added {sorted(added)[:10]})")
    # Re-point every string: where its container now sits, or, for a block cut into a séance, where
    # each of its pieces now sits (each piece keeps the block's citations).
    paths = {}
    def walk(node, pointer):
        if isinstance(node, (dict, list)):
            paths[id(node)] = pointer
            for name, child in (node.items() if isinstance(node, dict) else enumerate(node)):
                walk(child, f"{pointer}/{name}")
    walk(value, "")
    strings, cut_from = [], {}
    for entry, container, slot, leaf in homes:
        if id(container) not in paths:
            cut_from[id(container)] = entry   # a block now used in a built séance
            continue
        if isinstance(container, list):
            slot = next((index for index, child in enumerate(container) if child is leaf), slot)
        strings.append(dict(entry, pointer=f"{paths[id(container)]}/{slot}"))
    for container, field, block in born:
        source = cut_from[id(block)]
        strings.append(dict(source, pointer=f"{paths[id(container)]}/{field}", plain=container[field]))
    tome.domain["strings"] = strings
    return [{"correction": correction,
             "placed": [paths[id(item)]] if item is not None and id(item) in paths else []}
            for correction, item in moved]


def merge(tomes):
    """One domain.json for the whole guide: tome 2's lesson days after tome 1's, pointers renumbered.
    Tome 2's front matter moves under /tomes/1 so no pointer of it lands on tome 1's front matter."""
    first = tomes[0]
    value = {name: part for name, part in first.value.items() if name != "lesson_days"}
    value["lesson_days"] = []
    value["tomes"] = []
    strings = []
    for tome in tomes:
        shift = len(value["lesson_days"])
        tome.day_shift = shift
        value["lesson_days"].extend(tome.value["lesson_days"])
        front = {name: part for name, part in tome.value.items() if name != "lesson_days"}
        value["tomes"].append({"tome": tome.number, "day_shift": shift, "front_matter": front if tome is not first else None})
        for entry in tome.domain.get("strings", []):
            entry = dict(entry)
            entry["pointer"] = merged_pointer(tome, entry["pointer"], is_first=tome is first)
            strings.append(entry)
    return {"value": value, "strings": strings, "merged_from": [
        {"tome": tome.number, "lesson_days": len(tome.value["lesson_days"]), "pydelity_version": tome.domain.get("pydelity_version"),
         "issues": len(tome.issues)} for tome in tomes]}


def merged_pointer(tome, pointer, is_first):
    found = re.match(r"^/lesson_days/(\d+)(.*)$", pointer)
    if found:
        return f"/lesson_days/{int(found.group(1)) + tome.day_shift}{found.group(2)}"
    if is_first:
        return pointer
    return f"/tomes/{tome.number - 1}/front_matter{pointer}"


# ─── The builder ──────────────────────────────────────────────────────────────


# The CBEB level each grade's guide cites in its planning boxes (« Documentation : Guide du CBEB,
# étape 1, niveau 1 » in CI, « … niveau 2 » in CP).
CBEB_LEVEL = {"CI": "niveau 1", "CP": "niveau 2"}


class Builder:
    def __init__(self, tomes, edition, namespace, fiche_template, grade="CI"):
        self.tomes = tomes
        self.edition = edition
        self.grade = grade
        self.namespace = namespace
        self.fiche_template = fiche_template
        self.nodes, self.edges = [], []
        self.node_ids = set()
        self.edge_keys = set()
        self.experts = defaultdict(list)   # kind of case → lines
        self.notes = defaultdict(list)     # things done by a stated rule, for the sample check
        self.days = []                     # (tome, merged day index, day)
        for tome in tomes:
            for index, day in enumerate(tome.value["lesson_days"]):
                self.days.append((tome, index + tome.day_shift, day))
        self.attribution = dict(ATTRIBUTION, attributionStatement=(
            f"© RÉPUBLIQUE DU SÉNÉGAL, Ministère de l’Éducation nationale, 2023. Source: Guide de l’enseignant(e) {grade} – "
            f"{edition}, Tomes {' et '.join(str(tome.number) for tome in tomes)}."))

    # ── Writing nodes and edges ──

    def node(self, node_id, label, properties):
        assert node_id not in self.node_ids, f"duplicate id for {label}: {properties.get('description')!r}"
        self.node_ids.add(node_id)
        self.nodes.append({"id": node_id, "labels": [label], "properties": dict(identifier=node_id, **self.attribution, **properties)})
        return node_id

    def edge(self, kind, start, end):
        if (kind, start, end) in self.edge_keys:
            return
        self.edge_keys.add((kind, start, end))
        edge_id = stable_id(self.namespace, "edge", kind, start, end)
        self.edges.append({"id": edge_id, "type": kind, "start": start, "end": end,
                           "properties": {"identifier": edge_id, "relationshipType": kind}})

    def source(self, tome, pointer):
        """`metadata.source` for a node quoted from `pointer` (tome-local): the merged pointer the
        audit reads, pydelity's page indices, and where it sits in that tome's own file."""
        pages = sorted(tome.pages.get(pointer, []))
        return {"pointer": merged_pointer(tome, pointer, tome is self.tomes[0]), "pages": pages, "tome": tome.number,
                "tomePointer": pointer, "printedPages": [page for page in map(tome.printed_page, pages) if page is not None]}

    def where(self, tome, pointer, day=None):
        source = self.source(tome, pointer)
        printed = source["printedPages"]
        label = (day or {}).get("tab_label") or ""
        return f"Tome {tome.number}, {label}" + (f", p.{', '.join(map(str, printed[:3]))}" if printed else "")

    # ── The whole build ──

    def find_split_days(self):
        """pydelity starts a new day whenever a page tab reads differently, so one printed day can be
        read as two. The graph keeps the days as read (each séance must hang under the day pydelity
        put it in) and tells the experts, in two lists: tabs that print the same week, day and lesson
        numbers and differ only in bars, spacing or capitals (« Semaine 15 | Jour 1 | Leçon 37 », then
        « Semaine 15 Jour 1 Leçon 37 »), and tabs whose lesson numbers differ (« Leçon 22 » for 23)."""
        for (tome, _, before), (next_tome, _, after) in zip(self.days, self.days[1:]):
            if tome is not next_tome:
                continue
            same_day = day_number(before, "week") == day_number(after, "week") and day_number(before, "day") == day_number(after, "day")
            if same_day:
                kind = "split-day-format" if day_numbers(before) == day_numbers(after) else "split-day"
                self.experts[kind].append(
                    f"Tome {tome.number}: « {normalize(before.get('tab_label'))} » is followed by « {normalize(after.get('tab_label'))} », "
                    "read as two days because the page tab changes; kept as two day nodes")

    def check_reading(self):
        """What pydelity read but placed wrongly, found by comparing its reading with its own pages.
        What the corrections file has not moved stays as read (each séance must hang under the day
        pydelity put it in); the experts are told what to move, and asked to confirm what was moved."""
        for tome in self.tomes:
            for done in tome.corrections:
                correction = done["correction"]
                if correction.get("why"):
                    self.experts["corrected"].append(f"Tome {tome.number}, p.{correction['page']}: {correction['why']}")
            unplaced = defaultdict(list)
            for index, item in enumerate(tome.value.get("other_text") or []):
                if bare(item.get("kind")).replace(" ", "_") in FURNITURE:
                    continue
                for page in sorted(tome.pages.get(f"/other_text/{index}", ())):
                    unplaced[page].append(normalize(item.get("text")))
            for page, texts in sorted(unplaced.items()):
                self.experts["unplaced"].append(
                    f"Tome {tome.number}, p.{tome.printed_page(page)}: pydelity read {len(texts)} block(s) it placed in no day, "
                    f"so the graph does not have them: « {' » « '.join(text[:60] for text in texts[:6])} »"
                    + (" …" if len(texts) > 6 else ""))
            # Text pydelity read on a page (document.json) that no string of its domain.json cites:
            # dropped when the schema was filled, e.g. a séance heading lost when two séances were merged.
            cited = {re.split(r"[/.]", citation.get("place") or "")[0]
                     for entry in tome.domain.get("strings", []) for citation in entry.get("citations", [])}
            dropped = defaultdict(list)
            for unit in tome.document.get("units") or []:
                if unit.get("kind") == "figure" or unit.get("label") in FURNITURE | {"lesson_tab", "illustration"}:
                    continue
                if unit["id"] not in cited and unit.get("pieces"):
                    text = unit.get("text") if isinstance(unit.get("text"), dict) else {}
                    dropped[unit["pieces"][0]["page_index"]].append(normalize(text.get("plain")) or f"({unit.get('kind')})")
            for page, texts in sorted(dropped.items()):
                self.experts["dropped"].append(
                    f"Tome {tome.number}, p.{tome.printed_page(page)}: pydelity read « {' » « '.join(text[:70] for text in texts)} » "
                    "but kept it nowhere in its reading")
        tab_days = {tome.number: tome.tab_days() for tome in self.tomes}
        for seance in self.seances:
            tome, day = seance["tome"], seance["day"]
            read_as = (day_number(day, "week"), day_number(day, "day"))
            if not seance["activities"]:
                self.experts["empty-seance"].append(
                    f"{self.seance_where(seance)}: a séance with no activity. Some are printed so (a « Contenus » table and "
                    "nothing under it); others are one séance read in two. Check the page")
            if seance["local"] in tome.corrected_pointers:
                continue   # placed by a person from the PDF: its day is the corrections file's, not the tab's
            for part in [seance] + seance["activities"]:
                pages = tome.pages.get(part["local"])
                if not pages or None in read_as:
                    continue
                tab = tab_days[tome.number].get(min(pages))
                if tab and tab != read_as:
                    what = "the séance" if part is seance else f"« {normalize(part['activity'].get('title'))} »"
                    self.experts["page-day"].append(
                        f"{self.seance_where(seance)}: {what} starts on p.{tome.printed_page(min(pages))}, whose tab is "
                        f"Semaine {tab[0]} Jour {tab[1]}, but pydelity put it in Semaine {read_as[0]} Jour {read_as[1]}")
                    break

    def seance_where(self, seance):
        session = seance["session"]
        pages = sorted(self.source(seance["tome"], seance["local"])["printedPages"])
        return (f"Tome {seance['tome'].number}, {normalize(seance['day'].get('tab_label'))}, p.{', '.join(map(str, pages)) or '?'} · "
                f"{normalize(session.get('subject')) or '(no subject)'} {normalize(session.get('session_badge'))}".rstrip())

    def build(self):
        self.find_split_days()
        self.course = self.node(stable_id(self.namespace, self.edition, "course"), "Course", {
            "description": f"Lecture {self.grade} ({self.edition}) – Guide de l’enseignant(e)", "normalizedType": "Course",
            "position": 1, "audience": "teacher",
            "metadata": {"provenance": "inferred-from-guide", "gradeLevel": self.grade, "firstLanguage": self.edition,
                         "tomes": [tome.number for tome in self.tomes], "readBy": "pydelity",
                         "inferredFrom": f"the guide's cover: its title (« Guide de l'enseignant(e) {self.grade} »), its language and its tomes"}})
        self.framework = self.node(stable_id(self.namespace, "framework"), "StandardsFramework", {
            "description": f"CBEB – Langue et Communication, étape 1, {CBEB_LEVEL[self.grade]} ({self.grade})", "jurisdiction": "Sénégal",
            "adoptionStatus": "Adopted",
            "metadata": {"provenance": "inferred-from-guide",
                         "inferredFrom": f"the planning boxes' « Documentation » entry: « Guide du CBEB, étape 1, {CBEB_LEVEL[self.grade]} »"}})
        self.read_seances()
        self.check_reading()
        self.build_standards()
        self.resolve_refer_backs()
        self.build_routines()
        self.build_curriculum()
        self.build_document()
        return {"nodes": self.nodes, "relationships": self.edges}

    # ── Séances: what each one is, and what it prints ──

    def read_seances(self):
        """Every séance and activity of the guide, in printed order, with what the rules need."""
        self.seances = []    # dicts, printed order
        self.activities = {}  # merged activity pointer → dict
        for tome, merged_index, day in self.days:
            integration = is_integration_day(day)
            for session_index, session in enumerate(day["sessions"]):
                local = f"/lesson_days/{merged_index - tome.day_shift}/sessions/{session_index}"
                pointer = f"/lesson_days/{merged_index}/sessions/{session_index}"
                seance = {"tome": tome, "day": day, "day_index": merged_index, "local": local, "pointer": pointer,
                          "session": session, "discipline": discipline_of(session.get("subject")),
                          "kind": "integration" if integration else "lesson", "activities": []}
                self.seances.append(seance)
                for activity_index, activity in enumerate(session["activities"]):
                    activity_local = f"{local}/activities/{activity_index}"
                    text = " ".join(normalize(piece) for piece in strings_under(activity))
                    refers = REFERS_BACK.search(text)
                    sentence = re.split(r"(?<=[.!?])\s", text[refers.start():], maxsplit=1)[0] if refers else ""
                    entry = {"seance": seance, "index": activity_index, "local": activity_local,
                             "pointer": f"{pointer}/activities/{activity_index}", "activity": activity,
                             "name": activity_name(activity.get("title")), "text": text, "sentence": sentence,
                             "full": bool(activity.get("steps") or activity.get("tables")) and not refers and not integration,
                             "minutes": minutes_in(activity.get("duration")), "routines": [], "contentFrom": None}
                    seance["activities"].append(entry)
                    self.activities[entry["pointer"]] = entry

    # ── Standards: what the planning boxes print ──

    def build_standards(self):
        """Paliers, objectifs d'apprentissage and objectifs spécifiques, quoted from the planning boxes.
        Only a séance whose box prints an objective is aligned to it: the guide prints the box on the
        first leçon of a period, and nothing is copied to the séances that do not print it."""
        self.strands = {}
        self.standard_ids = {}
        for seance in self.seances:
            planning = seance["session"].get("planning") or []
            if not planning:
                continue
            palier = objective = None
            seance["objectives"] = []
            for entry_index, entry in enumerate(planning):
                label = key(entry.get("french_label"))
                text = normalize(entry.get("french_text"))
                if not text:
                    continue
                pointer = f"{seance['local']}/planning/{entry_index}"
                first_language = {"label": l1_field(entry, "label"), "text": l1_field(entry, "text")}
                if label.startswith("palier"):
                    palier = self.standard(seance, "substage", "Standard Grouping",
                                           f"{normalize(entry.get('french_label'))} : {text}", pointer, first_language,
                                           parent=self.strand_for(seance), palierNumber=number_in(label))
                elif "apprentissage" in label:
                    objective = self.standard(seance, "expectation", "Standard", text, pointer, first_language, parent=palier)
                    seance["objectives"].append(objective)
                elif "spécifique" in label or "specifique" in bare(label):
                    specific = self.standard(seance, "Objectif spécifique", "Standard", text, pointer, first_language,
                                             parent=objective or palier)
                    seance["objectives"].append(specific)

    def strand_for(self, seance):
        """The strand a quoted Palier belongs to, by the discipline of the séance that quotes it.
        The guide never names the strands: they are inferred, and named after the CBEB's domains."""
        discipline = seance["discipline"]
        if key(discipline).startswith("production d'écrits"):
            name = "Communication écrite – Production d'écrits"
        elif key(discipline).startswith(("langage", "poésie", "récitation")):
            name = "Communication orale"
        else:
            name = "Communication écrite – Lecture-écriture"
        if name not in self.strands:
            self.strands[name] = self.node(stable_id(self.namespace, "strand", name), "StandardsFrameworkItem", {
                "description": name, "statementType": "strand", "normalizedStatementType": "Standard Grouping",
                "metadata": {"provenance": "inferred-from-guide",
                             "inferredFrom": f"the discipline of the séances whose planning box quotes a Palier of it ({discipline}…)"}})
            self.edge("hasChild", self.framework, self.strands[name])
        return self.strands[name]

    def standard(self, seance, statement_type, normalized, description, pointer, first_language, parent, **extra):
        """One node per wording: an objective printed by several séances is one node. Keyed by the
        namespace and the French wording, so another edition of the same guide shares it."""
        identity = (statement_type, key(description))
        if identity not in self.standard_ids:
            metadata = {"provenance": "quoted-from-guide", "source": self.source(seance["tome"], pointer),
                        "firstLanguageText": first_language}
            metadata.update({name: value for name, value in extra.items() if value is not None})
            self.standard_ids[identity] = self.node(stable_id(self.namespace, "standard", *identity), "StandardsFrameworkItem", {
                "description": description, "statementType": statement_type, "normalizedStatementType": normalized,
                "metadata": metadata})
        if parent:
            self.edge("hasChild", parent, self.standard_ids[identity])
        return self.standard_ids[identity]

    # ── Refer-backs: which printing each activity follows ──

    def printings(self):
        """(routine discipline, name key) → every full printing of that activity, in printed order."""
        found = defaultdict(list)
        for pointer in sorted(self.activities, key=order):
            activity = self.activities[pointer]
            if activity["full"]:
                for name in name_keys(activity["name"]):
                    found[(routine_discipline(activity["seance"]["discipline"]), name)].append(pointer)
        return found

    def latest(self, discipline, names, at):
        """The latest full printing at or before `at`, in `discipline`, whose name is one of `names`."""
        wanted = set().union(*(name_keys(name) for name in names)) if names else set()
        candidates = [pointer for (told_in, told_name), pointed in self.printing_index.items()
                      if same_discipline(told_in, discipline) and told_name in wanted
                      for pointer in pointed if order(pointer) <= order(at)]
        return max(candidates, key=order, default=None)

    def resolve_refer_backs(self):
        self.printing_index = self.printings()
        self.followed = set()  # printing pointers some séance follows
        for seance in self.seances:
            for activity in seance["activities"]:
                self.content_from(activity)
                if not activity["sentence"] or seance["kind"] != "lesson":
                    continue
                discipline = self.refer_discipline(activity)
                if not discipline:
                    self.expert(activity, "no-discipline",
                                "the séance has no subject and its sentence names no discipline")
                    continue
                named_discipline = NAMED_DISCIPLINE.search(activity["sentence"])
                if re.search(r"\bL1\s*/\s*L2\b", seance["session"].get("subject") or "") and not named_discipline:
                    self.expert(activity, "two-languages", "the séance's subject joins two languages (L1/L2)")
                    continue
                # « la leçon de Langage L2 » in a Langage L1 séance: the sentence and the séance disagree
                # on the language. A démarche the sentence names outright is followed as printed (the
                # guide's words decide) and the case still goes to the experts; free prose is not
                # followed, since then neither the words nor the séance can be trusted to pick it.
                mismatch = bool(named_discipline and language_of(discipline) and language_of(seance["discipline"])
                                and language_of(discipline) != language_of(seance["discipline"]))
                named = self.named_demarches(activity)
                if mismatch:
                    consequence = "followed as printed" if named else "left unlinked"
                    self.expert(activity, "language-mismatch",
                                f"its sentence names {discipline}, but the séance is {seance['discipline']} ({consequence})")
                    if not named:
                        continue
                if named:
                    self.follow_named(activity, discipline, named)
                else:
                    self.follow_free_prose(activity, discipline)
        for seance in self.seances:
            for activity in seance["activities"]:
                if activity["full"] and activity["pointer"] in self.followed:
                    activity["routines"].insert(0, activity["pointer"])

    def refer_discipline(self, activity):
        said = NAMED_DISCIPLINE.search(activity["sentence"])
        return discipline_of(said.group(1)) if said else activity["seance"]["discipline"]

    @staticmethod
    def named_demarches(activity):
        found = NAMED_DEMARCHES.search(activity["sentence"])
        if not found:
            return []
        names = re.split(r"\s+\d+\s*min\b|\s+(?:E suit|En suivant)\b", found.group(1))[0]
        return [normalize(part) for part in re.split(r"\s+et\s+", names) if normalize(part)]

    def follow(self, activity, printing):
        if printing not in activity["routines"]:
            activity["routines"].append(printing)
        self.followed.add(printing)

    def follow_named(self, activity, discipline, names):
        for name in names:
            printing = self.latest(discipline, [name], activity["pointer"])
            if printing:
                self.follow(activity, printing)
            else:
                self.expert(activity, "never-printed",
                            f"names « {name} » ({discipline}), which the guide has not printed in full before it for that discipline")

    def follow_free_prose(self, activity, discipline):
        if self.follow_pinned_day(activity, discipline):
            return
        sentence = key(activity["sentence"])
        rule = next(((pattern, spec) for pattern, spec in FREE_PROSE if re.search(pattern, sentence)), None)
        if not rule:
            self.expert(activity, "free-prose", "no rule reads which démarche its sentence names")
            return
        pattern, spec = rule
        # A sentence naming L1 or L2 must agree with the discipline it is read in.
        said_language = re.search(r"\b(l[12])\b", sentence.split("démarche", 1)[-1])
        if said_language and not key(discipline).endswith(said_language.group(1)):
            self.expert(activity, "language-mismatch",
                        f"its sentence names {said_language.group(1).upper()}, but it is read in {discipline}")
            return
        candidates = self.free_prose_candidates(activity, discipline, pattern, spec, sentence)
        if candidates is None:
            return
        if not candidates:
            self.expert(activity, "free-prose", f"no printing in full of that démarche before it, in {discipline}")
            return
        if len(candidates) == 1:
            self.follow(activity, candidates[0])
            return
        # The words name several démarches (« l'apprentissage de lettres »: « Apprentissage de
        # nouvelles lettres » and « … (suite) »). The séance's own activity title decides when it is
        # exactly one of their names (decided 2026-12-15).
        own = name_keys(activity["name"])
        matching = [pointer for pointer in candidates if name_keys(self.activities[pointer]["name"]) & own]
        if len(matching) == 1:
            self.follow(activity, matching[0])
            self.notes["tie-by-title"].append(
                f"{self.activity_where(activity)}: « {activity['sentence'][:90]} » → {self.activities[matching[0]]['name']} "
                f"(printed {self.activity_where(self.activities[matching[0]])}), by its own title")
            return
        latest_day = max(order(pointer)[0] for pointer in candidates)
        same_day = [pointer for pointer in candidates if order(pointer)[0] == latest_day]
        if len(same_day) == 1:
            self.follow(activity, same_day[0])
            return
        options = ", ".join(sorted(self.activities[pointer]["name"] for pointer in same_day))
        self.expert(activity, "same-day", f"two printings on the same day could each be the one it follows: {options}")

    def follow_pinned_day(self, activity, discipline):
        """Follow the printing a sentence locates by week and day (`PINNED_DAY`); False when it names
        no day, or nothing on that day answers to its words — the other rules then read it as before.

        An activity whose name is the démarche's words wins; failing that, one whose name holds them
        or is held by them; failing that, a séance whose subject is the démarche (« la production
        d'écrits »), whose every printing it follows. Several at one rank go to the experts."""
        pinned = pinned_day(activity["sentence"])
        if not pinned:
            return False
        words = demarche_words(activity["sentence"])
        said_language = re.search(r"\bl([12])\b", key(activity["sentence"]).split("démarche", 1)[-1])
        if not words or (said_language and language_of(discipline) not in (None, said_language.group(1))):
            return False
        on_day = [pointer for pointer, entry in self.activities.items()
                  if entry["full"] and order(pointer) <= order(activity["pointer"])
                  and self.week_day(entry["seance"]) == pinned
                  and same_discipline(routine_discipline(entry["seance"]["discipline"]), discipline)]
        named = {pointer: content_words(self.activities[pointer]["name"].split("/")[-1]) for pointer in on_day}
        exact = [pointer for pointer in on_day if named[pointer] == words]
        nested = [pointer for pointer in on_day if named[pointer] and (named[pointer] <= words or words <= named[pointer])]
        by_subject = defaultdict(list)
        for pointer in on_day:
            seance = self.activities[pointer]["seance"]
            subject = content_words(seance["session"].get("subject"))
            if words <= subject and subject - DISCIPLINE_WORDS <= words:
                by_subject[seance["pointer"]].append(pointer)
        week, day = pinned
        for rank, found in (("its name", exact), ("its name", nested)):
            if len(found) == 1:
                self.follow(activity, found[0])
                self.note_pinned(activity, week, day, self.activities[found[0]]["name"], found[0])
                return True
            if len(found) > 1:
                options = ", ".join(sorted(self.activities[pointer]["name"] for pointer in found))
                self.expert(activity, "same-day", f"Semaine {week} Jour {day} prints several démarches its words name: {options}")
                return True
        if len(by_subject) == 1:
            printings = next(iter(by_subject.values()))
            for printing in printings:
                self.follow(activity, printing)
            seance = self.activities[printings[0]]["seance"]
            self.note_pinned(activity, week, day, f"the whole séance « {normalize(seance['session'].get('subject'))} »", printings[0])
            return True
        return False

    def note_pinned(self, activity, week, day, what, printing):
        self.notes["pinned-day"].append(
            f"{self.activity_where(activity)}: « {activity['sentence'][:100]} » → Semaine {week} Jour {day}, {what} "
            f"(printed {self.activity_where(self.activities[printing])})")

    def free_prose_candidates(self, activity, discipline, pattern, spec, sentence):
        """The printings a free-prose sentence may follow, each the latest of its name; None when the
        case has gone to the experts."""
        printed = [pointer for pointer, entry in self.activities.items()
                   if entry["full"] and order(pointer) <= order(activity["pointer"])
                   and same_discipline(routine_discipline(entry["seance"]["discipline"]), discipline)]
        if spec.get("only_one"):
            names = {key(self.activities[pointer]["name"]) for pointer in printed}
            if not names:
                return self.first_printing_after(activity, discipline)
            if len(names) != 1:
                self.expert(activity, "free-prose", f"{discipline} has printed {len(names)} démarches in full before it, "
                                                     "so « the démarche of the discipline » names none of them")
                return None
            chosen = printed
        else:
            chosen = [pointer for pointer in printed
                      if any(re.search(spec["names"], name) for name in name_keys(self.activities[pointer]["name"]))]
        if spec.get("day"):
            week, day = map(int, re.search(pattern, sentence).groups())
            chosen = [pointer for pointer in chosen if self.week_day(self.activities[pointer]["seance"]) == (week, day)]
        # Keep only the latest printing of each name: that is the one a séance follows.
        latest = {}
        for pointer in chosen:
            name = key(self.activities[pointer]["name"])
            if name not in latest or order(pointer) > order(latest[name]):
                latest[name] = pointer
        return list(latest.values())

    def first_printing_after(self, activity, discipline):
        """« E suit la démarche pour la récitation L2 » in week 2, when the guide prints that démarche
        only in week 9: the séance follows the first printing after it (decided 2026-12-16), provided
        the discipline prints one démarche in the whole guide. Listed for the experts to confirm."""
        later = sorted((pointer for pointer, entry in self.activities.items()
                        if entry["full"] and order(pointer) > order(activity["pointer"])
                        and same_discipline(routine_discipline(entry["seance"]["discipline"]), discipline)), key=order)
        names = {key(self.activities[pointer]["name"]) for pointer in later}
        if len(names) != 1:
            self.expert(activity, "free-prose", f"{discipline} has printed no démarche in full before it, and "
                                                 f"{len(names)} after it, so « the démarche of the discipline » names none of them")
            return None
        self.notes["printed-later"].append(
            f"{self.activity_where(activity)}: « {activity['sentence'][:90]} » → {self.activities[later[0]]['name']} "
            f"(printed {self.activity_where(self.activities[later[0]])})")
        return [later[0]]

    def week_day(self, seance):
        day = seance["day"]
        return day_number(day, "week"), day_number(day, "day")

    def content_from(self, activity):
        """« …en se référant au contenu de la Semaine 13 Jour 2 à la page 189 »: the séance whose
        content this activity uses, found by its page when one is given (a tab may be misprinted),
        else by its week and day; in the activity's own discipline."""
        found = CONTENT_FROM.search(activity["text"])
        if not found:
            return
        week, day, page = int(found.group(1)), int(found.group(2)), found.group(3)
        discipline = activity["seance"]["discipline"]
        tome = activity["seance"]["tome"]
        # Candidates: lesson séances of the same discipline in the same tome (page numbers restart
        # in each tome). The séance itself may be the one named: pydelity can merge a day's two
        # séances of one discipline, and the second one's reference then lands on the merged séance.
        same = [seance for seance in self.seances if seance["tome"] is tome and seance["kind"] == "lesson"
                and same_discipline(seance["discipline"], discipline)]
        by_page = [seance for seance in same if page and int(page) in self.source(tome, seance["local"])["printedPages"]]
        by_day = [seance for seance in same if self.week_day(seance) == (week, day)]
        chosen = narrowed(by_page, week, day, self) if by_page else narrowed(by_day, week, day, self)
        if len(chosen) == 1:
            activity["contentFrom"] = chosen[0]["pointer"]
            if self.week_day(chosen[0]) != (week, day):
                self.notes["content-from"].append(f"{self.activity_where(activity)}: « {found.group(0)} » → the séance on p.{page}, "
                                                  f"{chosen[0]['day'].get('tab_label')} (the week and day printed do not match that page)")
        else:
            self.expert(activity, "content-from", f"« {found.group(0)} » does not resolve to one {discipline} séance")

    # ── Routines: one per followed printing ──

    def routine_names(self):
        """Each followed printing's name, "<discipline> – <activity> (Semaine N)". A printing of the
        same activity twice in one week, both followed (a refer-back can name the earlier one by its
        day), adds the day, then the page, so no two routines share a name."""
        def name_at(pointer, detail):
            activity = self.activities[pointer]
            seance = activity["seance"]
            where = [f"Semaine {day_number(seance['day'], 'week')}"]
            if detail >= 1:
                where.append(f"Jour {day_number(seance['day'], 'day')}")
            if detail >= 2:
                where.append(f"p.{self.source(seance['tome'], activity['local'])['printedPages'][0]}")
            return f"{routine_discipline(seance['discipline'])} – {activity['name']} ({', '.join(where)})"
        names = {}
        for detail in range(3):
            pending = [pointer for pointer in self.followed if pointer not in names]
            counts = Counter(key(name_at(pointer, detail)) for pointer in pending)
            for pointer in pending:
                if counts[key(name_at(pointer, detail))] == 1 or detail == 2:
                    names[pointer] = name_at(pointer, detail)
        return names

    def build_routines(self):
        self.routine_ids = {}
        self.steps_by_routine = defaultdict(set)
        self.unphased = []
        names = self.routine_names()
        for pointer in sorted(self.followed, key=order):
            activity = self.activities[pointer]
            seance = activity["seance"]
            tome = seance["tome"]
            discipline = routine_discipline(seance["discipline"])
            week = day_number(seance["day"], "week")
            name = names[pointer]
            routine_id = self.node(stable_id(self.namespace, self.edition, "routine", tome.number, activity["local"]),
                                   "InstructionalRoutine", {
                                       "description": name, "position": len(self.routine_ids) + 1,
                                       "metadata": {"provenance": "quoted-from-guide", "role": "instructional-routine",
                                                    "source": self.source(tome, activity["local"]),
                                                    "discipline": discipline, "activity": activity["name"], "week": week,
                                                    "exampleContent": self.example_content(seance, activity)}})
            self.routine_ids[pointer] = (routine_id, name)
            for position, step in enumerate(self.steps_of(activity), start=1):
                step_id = self.node(stable_id(self.namespace, self.edition, "step", tome.number, step["pointer"]),
                                    "InstructionalRoutine", {
                                        "description": "\n".join(step["lines"]), "position": position,
                                        "metadata": dict({"provenance": "quoted-from-guide", "role": "instructional-routine",
                                                          "source": self.source(tome, step["pointer"]), "phase": step["phase"]},
                                                         **({"stepTitle": step["title"]} if step.get("title") else {}),
                                                         **({"continues": step["continues"]} if step.get("continues") else {}))})
                if step.get("continues"):
                    self.notes["continued-row"].append(
                        f"{name}, step {position}: a row under the merged « {normalize(step['continues'])[:60]} » cell above it")
                self.edge("hasPart", routine_id, step_id)
                self.steps_by_routine[routine_id].add(step_id)
                if step["phase"] is None:
                    self.unphased.append(f"{name}, step {position}: « {normalize(step['label'])[:90]} »")

    def example_content(self, seance, activity):
        """The printing's own day content (dialogue, letters, words, text), kept apart from the steps
        so a fiche never fills another séance's steps with it. Taken from the first place that holds it:
          1. the séance's contents table;
          2. the contents table of the same day's séance in the same discipline (the guide prints a
             day's dialogue once, on its first Langage séance, and the second séance exploits it);
          3. the « Contenu » entry of the séance's planning box (a récitation's poem);
          4. what the activity reads aloud or writes on the board, and its lines that open « Exemple »;
          5. otherwise the example is woven into the steps: the whole printing is the example
             (`inSteps`), and the case goes to the experts."""
        tried = [(seance, "contents table")] + [
            (other, f"contents table of {normalize(other['session'].get('subject'))} {other['session'].get('session_badge') or ''}".strip())
            for other in self.seances
            if other["day_index"] == seance["day_index"] and other is not seance and other["discipline"] == seance["discipline"]]
        for holder, where in tried:
            lines = contents_lines(holder["session"])
            if lines:
                if holder is not seance:
                    self.notes["example-elsewhere"].append(f"{self.activity_where(activity)}: from the {where}")
                return {"text": "\n".join(lines), "source": {"pointer": f"{holder['pointer']}/contents"}}
        for index, entry in enumerate(seance["session"].get("planning") or []):
            if key(entry.get("french_label")).startswith("contenu"):
                lines = labelled(l1_field(entry, "label"), l1_field(entry, "text")) + labelled(entry.get("french_label"), entry.get("french_text"))
                self.notes["example-elsewhere"].append(f"{self.activity_where(activity)}: from its planning box's « Contenu »")
                return {"text": "\n".join(lines), "source": {"pointer": f"{seance['pointer']}/planning/{index}"}}
        shown = shown_lines(activity["activity"], activity["local"], seance["tome"])
        if shown:
            self.notes["example-elsewhere"].append(f"{self.activity_where(activity)}: from its texts read aloud, its board and its « Exemple » lines")
            return {"text": "\n".join(shown), "source": {"pointer": activity["pointer"]}}
        self.experts["example-in-steps"].append(
            f"{self.activity_where(activity)}: the printing keeps no example apart from its steps; the whole printing is "
            "marked as the example, so a fiche must replace every one of its examples with the séance's own content")
        whole = blocks_lines(activity["activity"], activity["local"], seance["tome"])
        return {"text": "\n".join(whole), "source": {"pointer": activity["pointer"]}, "inSteps": True}

    def steps_of(self, activity):
        """Every table row and every printed step of a printing, in printed order: one routine step
        each, except a Je fais / Nous faisons / Tu fais table, whose every cell is a step."""
        found = []
        local = activity["local"]
        tome = activity["seance"]["tome"]
        blocks = [("table", index, table) for index, table in enumerate(activity["activity"].get("tables") or [])]
        blocks += [("step", index, step) for index, step in enumerate(activity["activity"].get("steps") or [])]
        blocks.sort(key=lambda block: (tome.place.get(f"{local}/{block[0]}s/{block[1]}", (10 ** 6, 0)), block[0], block[1]))
        for kind, index, block in blocks:
            if kind == "table":
                if label_column_shifted(block):
                    self.experts["label-shift"].append(
                        f"{self.activity_where(activity)}: the table's first label repeats its column header "
                        f"(« {normalize(block['rows'][0]['cells'][0])} »), so its labels were read one row off their "
                        "text and its steps' phases may each be the next row's; check the page against the PDF")
                found += table_steps(block, f"{local}/tables/{index}")
            else:
                found += printed_step(block, f"{local}/steps/{index}", tome)
        return found

    # ── Week → Leçon → day → séance ──

    def build_curriculum(self):
        weeks, lessons = {}, {}
        self.seance_ids = {}
        day_position = defaultdict(int)
        for seance_group in self.days_with_seances():
            tome, merged_index, day, seances = seance_group
            local_day = f"/lesson_days/{merged_index - tome.day_shift}"
            week_number = day_number(day, "week")
            if week_number not in weeks:
                weeks[week_number] = self.node(stable_id(self.namespace, self.edition, "week", week_number), "LessonGrouping", {
                    "description": day_text(day, "week"), "normalizedType": "Lesson Grouping", "groupName": "Semaine",
                    "position": week_number,
                    "metadata": {"provenance": "quoted-from-guide", "source": self.source(tome, local_day), "tome": tome.number}})
                self.edge("hasPart", self.course, weeks[week_number])
            integration = is_integration_day(day)
            metadata = {"provenance": "quoted-from-guide", "source": self.source(tome, local_day), "week": week_number,
                        "day": day_number(day, "day"), "lesson": day_number(day, "lesson")}
            if integration:
                day_id = self.node(stable_id(self.namespace, self.edition, "day", tome.number, local_day), "Assessment", {
                    "description": normalize(day.get("tab_label")), "normalizedType": "Assessment", "educationalUse": "Assessment",
                    "metadata": metadata})
                self.edge("hasPart", weeks[week_number], day_id)
            else:
                lesson_key = (week_number, day_number(day, "lesson"))
                if lesson_key not in lessons:
                    lessons[lesson_key] = self.node(stable_id(self.namespace, self.edition, "lesson", *lesson_key), "LessonGrouping", {
                        "description": day_text(day, "lesson"), "normalizedType": "Lesson Grouping", "groupName": "Leçon",
                        "position": lesson_key[1],
                        "metadata": {"provenance": "quoted-from-guide", "source": self.source(tome, local_day), "week": week_number}})
                    self.edge("hasPart", weeks[week_number], lessons[lesson_key])
                day_position[lesson_key] += 1
                day_id = self.node(stable_id(self.namespace, self.edition, "day", tome.number, local_day), "Lesson", {
                    "description": day_text(day, "day"), "normalizedType": "Lesson", "position": day_position[lesson_key],
                    "metadata": metadata})
                self.edge("hasPart", lessons[lesson_key], day_id)
            for position, seance in enumerate(seances, start=1):
                self.seance_node(seance, day_id, position)
            if day.get("home_activities"):
                self.homework_node(tome, local_day, day, day_id, len(seances) + 1)

    def days_with_seances(self):
        """Each day with its séances. A day with no séance and no homework gets no node: a page tab
        pydelity read twice (Wolof tome 2 opens so), or a misprinted tab whose séances the corrections
        file moved to their day — that tab alone would open a week that is not there (Seereer tome 1, p.139)."""
        by_day = defaultdict(list)
        for seance in self.seances:
            by_day[seance["day_index"]].append(seance)
        return [(tome, merged_index, day, by_day[merged_index]) for tome, merged_index, day in self.days
                if by_day[merged_index] or day.get("home_activities")]

    def seance_node(self, seance, day_id, position):
        tome, session = seance["tome"], seance["session"]
        subject = normalize(session.get("subject"))
        language = re.search(r"\bL([12])\b", subject)
        entries = []
        for activity in seance["activities"]:
            entry = {"number": activity["index"] + 1, "title": normalize(activity["activity"].get("title")),
                     "minutes": activity["minutes"], "source": {"pointer": activity["pointer"]},
                     "routines": [self.routine_ids[pointer][1] for pointer in activity["routines"]]}
            if activity["contentFrom"]:
                entry["contentFrom"] = activity["contentFrom"]
            entries.append(entry)
        minutes = sum(entry["minutes"] or 0 for entry in entries)
        properties = {
            "description": subject, "normalizedType": "Activity", "educationalUse": "Instruction", "position": position,
            "content": "\n".join(seance_lines(session, seance["local"], tome)),
            "metadata": {"provenance": "quoted-from-guide", "source": self.source(tome, seance["local"]),
                         "discipline": seance["discipline"], "language": f"L{language.group(1)}" if language else None,
                         "seance": number_in(session.get("session_badge")), "badge": session.get("session_badge"),
                         "sessionKind": seance["kind"], "week": day_number(seance["day"], "week"),
                         "day": day_number(seance["day"], "day"), "lesson": day_number(seance["day"], "lesson"),
                         "activities": entries}}
        if minutes:
            properties["timeRequired"] = f"PT{minutes}M"
        seance_id = self.node(stable_id(self.namespace, self.edition, "seance", tome.number, seance["local"]), "Activity", properties)
        self.seance_ids[seance["pointer"]] = seance_id
        self.edge("hasPart", day_id, seance_id)
        for objective in seance.get("objectives") or []:
            self.edge("hasEducationalAlignment", seance_id, objective)
        for activity in seance["activities"]:
            for pointer in activity["routines"]:
                self.edge("usesRoutine", seance_id, self.routine_ids[pointer][0])

    def homework_node(self, tome, local_day, day, day_id, position):
        home = day["home_activities"]
        pointer = f"{local_day}/home_activities"
        lines = lines_of(home.get("heading"))
        for item in home.get("items") or []:
            text = lines_of(item.get("text"))
            if text:
                lines.append(" ".join(filter(None, [item.get("marker"), text[0]])))
                lines += text[1:]
        for illustration in home.get("illustrations") or []:
            lines += lines_of(illustration.get("printed_text"))
        self.edge("hasPart", day_id, self.node(stable_id(self.namespace, self.edition, "homework", tome.number, pointer), "Activity", {
            "description": normalize(home.get("heading")), "normalizedType": "Activity", "educationalUse": "Instruction",
            "position": position, "content": "\n".join(lines),
            "metadata": {"provenance": "quoted-from-guide", "source": self.source(tome, pointer), "sessionKind": "homework",
                         "week": day_number(day, "week"), "day": day_number(day, "day")}}))

    # ── The fiche document ──

    def build_document(self):
        document = self.node(stable_id(self.namespace, self.edition, "fiches"), "TeachingLearningMaterial", {
            "description": f"Fiches de leçon – {self.grade} {self.edition}", "position": 1, "audience": "teacher",
            "metadata": {"provenance": "document", "role": "teaching-learning-material"}})
        self.edge("covers", document, self.course)
        formatter = self.node(stable_id(self.namespace, self.edition, "fiche-formatter"), "Formatter", {
            "description": f"Fiche pédagogique – niveau {self.grade}", "position": 1, "gradeLevel": [self.grade],
            "metadata": {"provenance": "document", "template": "backend/scripts/audit/fiche/FICHE_FORMAT.md"}})
        self.edge("hasPart", document, formatter)
        for position, (title, text) in enumerate(fiche_sections(self.fiche_template), start=1):
            spec = self.node(stable_id(self.namespace, self.edition, "fiche-spec", title), "FormatterSpec", {
                "description": title, "position": position, "content": text, "metadata": {"provenance": "document"}})
            self.edge("hasPart", formatter, spec)
        position = 0
        for seance in self.seances:
            if seance["kind"] != "lesson":
                continue
            position += 1
            day, session = seance["day"], seance["session"]
            title = " · ".join(filter(None, map(normalize, [day.get("week"), day.get("day"), session.get("subject"),
                                                             session.get("session_badge")])))
            section = self.node(stable_id(self.namespace, self.edition, "fiche-section", seance["tome"].number, seance["local"]),
                                "DocumentSection", {"description": title, "position": position, "metadata": {"provenance": "document"}})
            self.edge("hasPart", document, section)
            self.edge("covers", section, self.seance_ids[seance["pointer"]])

    # ── Reporting ──

    def activity_where(self, activity):
        seance = activity["seance"]
        subject = " ".join(filter(None, [seance["session"].get("subject"), seance["session"].get("session_badge")])) or "(no subject)"
        return f"{self.where(seance['tome'], seance['local'], seance['day'])} · {subject}"

    def expert(self, activity, kind, reason):
        self.experts[kind].append(f"{self.activity_where(activity)}: {reason}. « {normalize(activity['sentence'])[:160]} »")


# ─── What a séance prints, line by line ───────────────────────────────────────


def strings_under(node):
    if isinstance(node, str):
        yield node
    elif isinstance(node, dict):
        for name, child in node.items():
            if name == "description" and "printed_text" in node:
                continue  # an illustration's description is pydelity's, not the guide's
            if name == "other_text":
                for item in child or []:
                    if item.get("kind") not in FURNITURE:
                        yield from strings_under(item.get("text"))
                continue
            yield from strings_under(child)
    elif isinstance(node, list):
        for child in node:
            yield from strings_under(child)


def seance_lines(session, local, tome):
    """Everything a séance prints, in printed order: its planning box, its contents table, then
    its activities. One pydelity text per line (a text of several lines gives several)."""
    lines = []
    if session.get("planning_heading"):
        lines += lines_of(session["planning_heading"])
    for entry in session.get("planning") or []:
        for label, text in ((l1_field(entry, "label"), l1_field(entry, "text")), (entry.get("french_label"), entry.get("french_text"))):
            lines += labelled(label, text)
    lines += lines_of(session.get("contents_heading"))
    for row in session.get("contents") or []:
        label = " / ".join(filter(None, [l1_field(row, "label"), row.get("french_label")]))
        for value in (l1_field(row, "content"), row.get("content_french")):
            lines += labelled(label, value)
    lines += lines_of(session.get("contents_note"))
    for index, activity in enumerate(session.get("activities") or []):
        lines += activity_lines(activity, f"{local}/activities/{index}", tome)
    lines += other_lines(session.get("other_text"))
    return lines


def contents_lines(session):
    lines = []
    for row in session.get("contents") or []:
        label = " / ".join(filter(None, [l1_field(row, "label"), row.get("french_label")]))
        for value in (l1_field(row, "content"), row.get("content_french")):
            lines += labelled(label, value)
    return lines


def shown_lines(node, pointer, tome):
    """What an activity reads aloud (reading_texts), writes on the board (board_displays) and gives
    as an example (lines opening « Exemple »), anywhere in it, steps included."""
    lines = []
    if isinstance(node, dict):
        for kind in ("reading_texts", "board_displays"):
            for index, block in enumerate(node.get(kind) or []):
                lines += block_lines(kind, block, f"{pointer}/{kind}/{index}", tome)
        for name, child in node.items():
            if name in ("reading_texts", "board_displays", "illustrations"):
                continue
            if isinstance(child, list):
                for index, item in enumerate(child):
                    lines += shown_lines(item, f"{pointer}/{name}/{index}", tome)
            elif isinstance(child, dict):
                lines += shown_lines(child, f"{pointer}/{name}", tome)
            elif isinstance(child, str):
                lines += [line for line in lines_of(child) if re.match(r"\s*Exemples?\s*:", line)]
    return lines


# A day's week, day and lesson as its page tab prints them, part by part. pydelity fills `week`,
# `day` and `lesson` from the tab; when it leaves them empty (tome 2 of the Seereer guide, p.84),
# the numbers are read from the whole tab and the tab's own text stands for the part.
TAB_PART = {"week": r"semaine\s*(\d+)", "day": r"jour\s*(\d+)", "lesson": r"lecon\s*(\d+)"}


def day_number(day, part):
    number = number_in(day.get(part))
    if number is None and not normalize(day.get(part)):
        found = re.search(TAB_PART[part], bare(day.get("tab_label")))
        number = int(found.group(1)) if found else None
    return number


def day_text(day, part):
    return normalize(day.get(part)) or normalize(day.get("tab_label"))


# A day is an integration (or evaluation) day when its page tab prints no « Leçon N ». Testing
# for the word « Intégration » missed the tabs that name the week in the first language only
# (CP: « SEMAINE 9 : Boole mooñ ») and every « Évaluation de niveau » day.
LESSON_NUMBER = re.compile(r"le[cç]on\s*\d", re.I)


def is_integration_day(day):
    return not (LESSON_NUMBER.search(day.get("tab_label") or "") or LESSON_NUMBER.search(day.get("lesson") or ""))


def day_numbers(day):
    """What identifies a printed day: its week, day and lesson numbers, and whether it is an
    integration day (`is_integration_day`). Two tabs that agree on these are one day, however their bars, spacing or
    capitals differ."""
    return (day_number(day, "week"), day_number(day, "day"), day_number(day, "lesson"),
            is_integration_day(day))


def l1_field(entry, field):
    """A first-language field of a planning box or « Contenus » row. The Pulaar schema
    named these after Pulaar (pulaar_label, content_pulaar); the schema of every other
    edition names them l1_label, content_l1. Both read the same."""
    if field == "content":
        return entry.get("content_l1", entry.get("content_pulaar"))
    return entry.get(f"l1_{field}", entry.get(f"pulaar_{field}"))


def labelled(label, text):
    """"Label : first line", then the text's other lines."""
    text_lines = lines_of(text)
    if not text_lines:
        return []
    label = normalize(label)
    return ([f"{label} : {text_lines[0]}"] if label else [text_lines[0]]) + text_lines[1:]


def other_lines(items):
    return [line for item in items or [] if item.get("kind") not in FURNITURE for line in lines_of(item.get("text"))]


def activity_lines(activity, pointer, tome):
    """An activity's heading, then its blocks (paragraphs, tables, lists, board displays, texts,
    steps) in the order they were printed."""
    heading = " – ".join(filter(None, [normalize(activity.get("title")), normalize(activity.get("duration")),
                                       normalize(activity.get("page_reference"))]))
    return ([heading] if heading else []) + blocks_lines(activity, pointer, tome)


BLOCK_KINDS = ["paragraphs", "board_displays", "tables", "reading_texts", "lists", "steps", "illustrations"]


def blocks_lines(container, pointer, tome):
    blocks = []
    for kind in BLOCK_KINDS:
        for index, block in enumerate(container.get(kind) or []):
            place = tome.place.get(f"{pointer}/{kind}/{index}", (10 ** 6, 0))
            blocks.append((place, BLOCK_KINDS.index(kind), index, kind, block))
    lines = []
    for _, _, index, kind, block in sorted(blocks, key=lambda item: item[:3]):
        lines += block_lines(kind, block, f"{pointer}/{kind}/{index}", tome)
    return lines + other_lines(container.get("other_text"))


def block_lines(kind, block, pointer, tome):
    if kind == "paragraphs":
        return labelled(block.get("label"), block.get("text")) + lines_of(block.get("french_translation"))
    if kind == "board_displays":
        rows = [" | ".join(normalize(cell) for cell in row.get("cells") or [] if normalize(cell)) for row in block.get("rows") or []]
        return [row for row in rows if row] + lines_of(block.get("text")) + lines_of(block.get("page_reference"))
    if kind == "tables":
        return table_lines(block)
    if kind == "reading_texts":
        return lines_of(" ".join(filter(None, [normalize(block.get("portion_label")), normalize(block.get("title"))]))) + lines_of(block.get("text"))
    if kind == "lists":
        lines = lines_of(block.get("heading"))
        for item in block.get("items") or []:
            text = lines_of(item.get("text"))
            if text:
                lines.append(" ".join(filter(None, [normalize(item.get("marker")), text[0]])))
                lines += text[1:]
        return lines
    if kind == "steps":
        heading = " – ".join(filter(None, [normalize(block.get("title")), normalize(block.get("duration")),
                                           normalize(block.get("page_reference"))]))
        return ([heading] if heading else []) + blocks_lines(block, pointer, tome)
    if kind == "illustrations":
        return lines_of(block.get("printed_text"))
    return []


def table_lines(table):
    headers = [normalize(header) for header in table.get("column_headers") or []]
    lines = lines_of(table.get("heading"))
    if headers and any(headers):
        lines.append(" | ".join(header for header in headers if header))
    for row in table.get("rows") or []:
        for column, cell in enumerate(row.get("cells") or []):
            header = headers[column] if column < len(headers) and column > 0 else ""
            lines += labelled(header, cell)
    return lines


# ─── Routine steps ────────────────────────────────────────────────────────────


def is_gradual_release(headers):
    named = [bare(header) for header in headers if normalize(header)]
    return bool(named) and all(header in GRADUAL_RELEASE for header in named)


def table_steps(table, pointer, title=None):
    """A Je fais / Nous faisons / Tu fais table: one step per cell, its column giving its phase.
    Any other table: one step per row, labelled by its first cell."""
    headers = [normalize(header) for header in table.get("column_headers") or []]
    steps = []
    if is_gradual_release(headers):
        for row_index, row in enumerate(table.get("rows") or []):
            for column, cell in enumerate(row.get("cells") or []):
                if not lines_of(cell) or column >= len(headers):
                    continue
                steps.append({"pointer": f"{pointer}/rows/{row_index}/cells/{column}", "label": headers[column],
                              "lines": [headers[column]] + lines_of(cell), "phase": GRADUAL_RELEASE[bare(headers[column])],
                              "title": title})
        return steps
    for row_index, row in enumerate(table.get("rows") or []):
        cells = row.get("cells") or []
        if continues_row_above(cells, headers, steps):
            # The « Étapes » cell above spans this row too: the guide prints one step over several
            # rows, so this row keeps that step's label and phase, and its cells sit under the
            # columns after the label. It stays its own node (each printed row is quoted once)
            # marked `continues`, so a fiche joins it to the step above rather than counting a new one.
            spanned = steps[-1]
            lines = []
            for header, cell in zip(headers[1:], filled(cells)):
                lines += labelled(header, cell)
            if lines:
                steps.append({"pointer": f"{pointer}/rows/{row_index}", "label": spanned["label"], "lines": lines,
                              "phase": spanned["phase"], "title": title, "continues": spanned["label"]})
            continue
        label = lines_of(cells[0] if cells else "")
        lines = list(label)
        for column, cell in enumerate(cells[1:], start=1):
            header = headers[column] if column < len(headers) else ""
            lines += labelled(header, cell)
        if not lines:
            continue
        steps.append({"pointer": f"{pointer}/rows/{row_index}", "label": " ".join(label),
                      "lines": lines, "phase": phase_of(" ".join(label)) if label else None, "title": title})
    return steps


def continues_row_above(cells, headers, steps_so_far):
    """A row printed with fewer cells than the table has columns, under a step already started,
    whose first cell is no step label: the label cell above it is merged down over it."""
    cells = filled(cells)
    if not steps_so_far or not headers or not cells or len(cells) >= len(headers):
        return False
    return phase_of(cells[0]) is None


def narrowed(candidates, week, day, builder):
    """Several séances on the page (or day) named: « le contenu » is the one that prints a contents
    table; then the one on the week and day the reference prints."""
    for keep in (lambda seance: bool(seance["session"].get("contents")),
                 lambda seance: builder.week_day(seance) == (week, day)):
        if len(candidates) > 1 and any(keep(seance) for seance in candidates):
            candidates = [seance for seance in candidates if keep(seance)]
    return candidates


def filled(cells):
    """A row's cells without the empty ones pydelity pads on its right."""
    cells = list(cells or [])
    while cells and not normalize(cells[-1]):
        cells.pop()
    return cells


def label_column_shifted(table):
    """The first row's label repeats the label column's header (« Daawe/ Étapes » under « Étapes »):
    pydelity read the labels one row off their text, so each row's phase may be its neighbour's."""
    headers = table.get("column_headers") or []
    rows = table.get("rows") or []
    first_cells = (rows[0].get("cells") or []) if rows else []
    if not headers or not first_cells:
        return False
    french = lambda text: bare((text or "").split("/")[-1])
    return bool(french(first_cells[0])) and french(first_cells[0]) == french(headers[0])


def printed_step(step, pointer, tome):
    """A printed "Étape N : …": one routine step for its title and its own text, then a step per
    cell or row of each table it holds (a Je fais / Nous faisons / Tu fais table inside a step keeps
    the step's title in `stepTitle`, since a cell's description may hold only the cell's text)."""
    title = normalize(step.get("title"))
    heading = " – ".join(filter(None, [title, normalize(step.get("duration")), normalize(step.get("page_reference"))]))
    own = {name: part for name, part in step.items() if name != "tables"}
    body = blocks_lines(own, pointer, tome)
    steps = []
    tables = step.get("tables") or []
    if body or not tables:
        steps.append({"pointer": pointer, "label": title, "lines": [heading] + body, "phase": phase_of(title)})
    for index, table in enumerate(tables):
        steps += table_steps(table, f"{pointer}/tables/{index}", title=title)
    return steps


# ─── The fiche template ───────────────────────────────────────────────────────

# The one change the team made to the template on 2026-12-15: a fiche's steps are the steps of the
# routine its activity follows, as many and in the same order, each labelled with its phase. The
# five phases become the labels, no longer five fixed steps.
STEPS_RULE_OLD = re.compile(r"- Une séance de plusieurs activités : .*?(?=\n- Chaque phase a)", re.S)
STEPS_RULE_NEW = (
    "- **Les étapes de la fiche sont celles de la routine que suit chaque activité** (la démarche imprimée en entier\n"
    "  dans le guide) : autant d'étapes que la routine, dans son ordre, chacune étiquetée de sa phase (tableau\n"
    "  ci-dessus). Les cinq phases ne sont pas cinq étapes fixes : elles étiquettent les étapes de la routine. Une\n"
    "  séance de plusieurs activités enchaîne les étapes de la routine de chaque activité (nommée dans `activite`).\n"
    "  Une activité qui ne suit aucune routine garde les étapes que la séance imprime.\n"
    "- Les minutes des étapes d'une activité font la durée que le guide donne à cette activité ; le total\n"
    "  fait la durée de la séance.\n"
)


def fiche_sections(path):
    """The template split at its "## " headings: (title, text), the opening as "Principe"."""
    text = open(path, encoding="utf-8").read()
    changed, count = STEPS_RULE_OLD.subn(STEPS_RULE_NEW, text)
    if count != 1:
        raise SystemExit(f"{path}: the steps rule to replace was not found once (found {count})")
    parts = re.split(r"^## ", changed, flags=re.M)
    sections = [("Principe", parts[0].strip())]
    for part in parts[1:]:
        title, _, body = part.partition("\n")
        sections.append((title.strip(), f"## {title.strip()}\n{body}".strip()))
    return sections


# ─── Report ───────────────────────────────────────────────────────────────────

EXPERT_KINDS = [
    ("never-printed", "Explicit refer-backs to a démarche the guide has not printed in full before them, for that discipline"),
    ("free-prose", "Free-prose refer-backs no rule resolves"),
    ("same-day", "Two printings on the same day that could each be the one a séance follows"),
    ("corrected", "Moved by a person, from the PDF, through the corrections file: please confirm"),
    ("unplaced", "Guide text pydelity read but placed in no day (missing from the graph)"),
    ("page-day", "Séances or activities pydelity put in a day other than the one their page's tab prints"),
    ("dropped", "Guide text pydelity read on a page but kept nowhere (a heading lost when two séances were merged, …)"),
    ("empty-seance", "Séances with no activity"),
    ("split-day-format", "One printed day read as two: its page tabs print the same numbers, differently laid out"),
    ("split-day", "One printed day read as two: its page tabs print different lesson numbers"),
    ("label-shift", "Step tables whose labels were read one row off their text"),
    ("language-mismatch", "Sentences naming L1 or L2 against the discipline they are read in"),
    ("no-discipline", "Séances with no subject whose sentence names no discipline"),
    ("two-languages", "Séances whose subject joins two languages"),
    ("content-from", "« contenu de la Semaine X Jour Y » that does not resolve to one séance"),
    ("example-in-steps", "Routines whose example cannot be kept apart from their steps"),
]


def report(builder, graph, merged, out_folder):
    labels = Counter(node["labels"][0] for node in graph["nodes"])
    edges = Counter(edge["type"] for edge in graph["relationships"])
    seances = [seance for seance in builder.seances]
    lesson = sum(1 for seance in seances if seance["kind"] == "lesson")
    homework = sum(1 for node in graph["nodes"] if (node["properties"].get("metadata") or {}).get("sessionKind") == "homework")
    routines = sorted(builder.routine_ids.items(), key=lambda item: order(item[0]))
    links = edges.get("usesRoutine", 0)
    expert_total = sum(len(lines) for lines in builder.experts.values()) + len(builder.unphased)
    lines = [
        f"# Build report — {builder.grade} reading ({builder.edition}), from pydelity", "",
        f"Target namespace `{builder.namespace}`, Course « Lecture {builder.grade} ({builder.edition}) – Guide de l’enseignant(e) ». "
        f"Built by `backend/scripts/pydelity-graph/build-graph.py` from pydelity's reading of "
        + ", ".join(f"tome {tome.number} ({len(tome.value['lesson_days'])} days, pydelity {tome.domain.get('pydelity_version')})"
                    for tome in builder.tomes) + ".", "",
        "## Counts", "",
        f"- {len(seances)} séances over {labels.get('Lesson', 0) + labels.get('Assessment', 0)} days: {lesson} lesson séances (one fiche section each), "
        f"{len(seances) - lesson} on integration days; {homework} days of homework.",
        f"- {len(routines)} routines (one per printing in full that some séance follows), "
        f"{sum(1 for node in graph['nodes'] if node['labels'] == ['InstructionalRoutine']) - len(routines)} steps, {links} usesRoutine links.",
        f"- {expert_total} cases for the experts (listed below).", "",
        "| Node | Count |", "|---|---|", *[f"| {label} | {count} |" for label, count in sorted(labels.items())], "",
        "| Edge | Count |", "|---|---|", *[f"| {kind} | {count} |" for kind, count in sorted(edges.items())], "",
        "## Label → phase", "",
        "A step's phase comes from its printed label: its French part (after the last « / »), without « Étape N : », "
        "case, accents and hyphens ignored, matched from its start, first match wins. The columns of a "
        "*Je fais / Nous faisons / Tu fais* table give phases 2, 3 and 4. A label no pattern matches gets no phase.", "",
        "| Label starts with | Phase |", "|---|---|",
        *[f"| `{pattern}` | {phase} |" for pattern, phase in PHASE_TABLE], "",
        "## Routines", "",
        "| Routine | Steps | Séances following it |", "|---|---|---|",
    ]
    step_counts = Counter()
    users = Counter()
    for edge in graph["relationships"]:
        if edge["type"] == "hasPart":
            step_counts[edge["start"]] += 1
        if edge["type"] == "usesRoutine":
            users[edge["end"]] += 1
    for pointer, (routine_id, name) in routines:
        lines.append(f"| {name} | {step_counts[routine_id]} | {users[routine_id]} |")
    lines += ["", "## Needs an expert", "",
              "The script leaves the link out in each of these cases. Each line gives the séance, its pages and its sentence.", ""]
    for kind, title in EXPERT_KINDS:
        cases = builder.experts.get(kind, [])
        lines += [f"### {title} ({len(cases)})", ""] + [f"- {case}" for case in cases] + [""]
    lines += [f"### Routine steps whose label has no phase ({len(builder.unphased)})", ""]
    lines += [f"- {case}" for case in builder.unphased] + [""]
    lines += ["## Decided by a stated rule (for the sample check)", ""]
    for kind, title in [("pinned-day", "Refer-backs linked to the printing on the week and day their sentence names: please confirm"),
                        ("printed-later", "Refer-backs linked to the first printing AFTER them, the guide printing that démarche "
                                          "only later: please confirm"),
                        ("tie-by-title", "Same-day ties settled by the séance's own activity title"),
                        ("content-from", "Content found by page where the printed week and day disagree"),
                        ("example-elsewhere", "Example content not taken from the printing séance's own contents table"),
                        ("continued-row", "Table rows printed under a merged step cell (kept as a node marked `continues`, "
                                          "with the step's phase; a fiche joins it to the step above)")]:
        cases = builder.notes.get(kind, [])
        lines += [f"### {title} ({len(cases)})", ""] + [f"- {case}" for case in cases] + [""]
    nodes_by_id = {node["id"]: node for node in graph["nodes"]}
    aligned = {edge["start"] for edge in graph["relationships"] if edge["type"] == "hasEducationalAlignment"}
    unaligned = sum(1 for node in graph["nodes"]
                    if (node["properties"].get("metadata") or {}).get("sessionKind") == "lesson" and node["id"] not in aligned)
    backwards = []
    phase_rank = {phase: rank for rank, phase in enumerate([PHASE_1, PHASE_2, PHASE_3, PHASE_4, PHASE_5])}
    for pointer, (routine_id, name) in routines:
        steps = sorted((nodes_by_id[step_id] for step_id in builder.steps_by_routine.get(routine_id, ())),
                       key=lambda node: node["properties"]["position"])
        ranks = [phase_rank[node["properties"]["metadata"]["phase"]] for node in steps if node["properties"]["metadata"]["phase"]]
        if ranks != sorted(ranks):
            backwards.append(name)
    lines += [
        "## The audit's warnings, explained", "",
        f"- **A1, séances aligned to no objective ({unaligned} lesson séances).** The guide prints a planning box "
        "(Palier, objectif d'apprentissage, objectif spécifique) only on the first leçon of a period. A séance is "
        "aligned only to the objectives its own box prints; nothing is copied to the séances that print none "
        "(decided 2026-12-15).",
        f"- **R3, steps with no phase ({len(builder.unphased)}).** Listed above under « Routine steps whose label has no "
        "phase »: a repeated column header, or a row whose first cell is prose continued from the page before. They "
        "keep no phase rather than borrow one from the row above.",
        f"- **R3, phases that go backwards ({len(backwards)} routines).** The guide's own order, kept as printed: a "
        "*Je fais / Nous faisons / Tu fais* table repeats 2 → 3 → 4 on each of its rows (one row per sub-activity), "
        "and some tables print a guided step after a free one (Langage L1 Acquisition prints « Fixation des notions » "
        "after « Production de dialogues par groupes »). " + "; ".join(backwards),
        "- **R5, routines no séance uses.** None by construction: a printing becomes a routine only when a séance follows it.",
        "- **R6, free-prose refer-backs that reach no routine.** Every one is listed above under « Needs an expert » "
        "(no rule resolves it, the discipline has no printing before it, its sentence and séance disagree on the "
        "language, or the séance has no subject).", "",
    ]
    lines += ["## Corrections to pydelity's reading", ""]
    corrected = [(tome, done) for tome in builder.tomes for done in tome.corrections]
    if not corrected:
        lines += ["None: the graph is pydelity's reading as it is.", ""]
    else:
        lines += [f"{sum(1 for _, done in corrected if done['correction'].get('why'))} corrections, each checked by a person "
                  "against the PDF, were applied to pydelity's reading before the build. They only move what pydelity "
                  "read: the script counts the guide's words before and after and refuses the file if one differs. "
                  "The merged domain.json the audit reads is the corrected one; pydelity's own files are untouched.", "",
                  "| Tome | Page | What was wrong | Checked against |", "|---|---|---|---|"]
        lines += [f"| {tome.number} | {done['correction']['page']} | {done['correction']['why']} | {done['correction'].get('checked', '')} |"
                  for tome, done in corrected if done["correction"].get("why")]
        lines += [""]
    lines += ["## pydelity", ""]
    for tome in builder.tomes:
        lines.append(f"- Tome {tome.number}: {len(tome.issues)} issue(s) reported by pydelity.")
    open(os.path.join(out_folder, "BUILD_REPORT.md"), "w", encoding="utf-8").write("\n".join(lines) + "\n")


# ─── Main ─────────────────────────────────────────────────────────────────────


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--edition", required=True, help="the edition's first language, e.g. Pulaar")
    parser.add_argument("--namespace", required=True, help="e.g. senegal/ci/reading")
    parser.add_argument("--grade", default="CI", choices=sorted(CBEB_LEVEL), help="the guide's grade (default CI)")
    parser.add_argument("--tome", nargs=2, action="append", metavar=("NUMBER", "FOLDER"), required=True,
                        help="a tome's number and its pydelity output folder (domain.json + document.json); repeat per tome")
    parser.add_argument("--merged-domain", required=True, help="where to write the merged domain.json the audit reads")
    parser.add_argument("--out", required=True, help="the folder for knowledge_graph.json and BUILD_REPORT.md")
    parser.add_argument("--fiche-template", default=FICHE_TEMPLATE)
    parser.add_argument("--corrections", help="a corrections file, checked against the PDF (see « Corrections to pydelity's reading »)")
    args = parser.parse_args()

    corrections = json.load(open(args.corrections, encoding="utf-8"))["tomes"] if args.corrections else None
    tomes = [Tome(int(number), folder, corrections) for number, folder in sorted(args.tome, key=lambda pair: int(pair[0]))]
    merged = merge(tomes)
    with open(args.merged_domain, "w", encoding="utf-8") as handle:
        json.dump(merged, handle, ensure_ascii=False)
    builder = Builder(tomes, args.edition, args.namespace, args.fiche_template, args.grade)
    graph = builder.build()
    os.makedirs(args.out, exist_ok=True)
    with open(os.path.join(args.out, "knowledge_graph.json"), "w", encoding="utf-8") as handle:
        json.dump(graph, handle, ensure_ascii=False, indent=1)
    report(builder, graph, merged, args.out)
    print(f"wrote {len(graph['nodes'])} nodes, {len(graph['relationships'])} relationships to {args.out}")


if __name__ == "__main__":
    main()
