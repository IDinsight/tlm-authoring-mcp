#!/usr/bin/env python3
"""
Corrections from the inspector's fifth round of reviews (n°41–60, CP Seereer and CP Wolof, 2026-12-25), plus the fixes an
audit of rounds 1–4 found missing or wrong, no model.

    python3 apply-review-rules-5.py <manifest.json> <identities.json> <out_dir>

Reads the stage after the corrected round 4 (rules4b) and writes a new stage like the earlier rounds: changed
fiches under <out_dir>/<grade>/, a manifest, the identities (OA/OS changed for n°43), and a report of which rules
touched which fiche. Each rule names the review it answers.
"""
import collections
import json
import os
import re
import sys

CHOICE = "[à compléter par l'enseignant(e) : au choix, selon le niveau de la classe et les réalités locales]"
REMEDIATION_CHOICE = "[à compléter par l'enseignant(e), selon les difficultés repérées chez les élèves]"


def map_strings(value, change):
    """Apply change to every string inside a fiche's nested lists and dicts."""
    if isinstance(value, str):
        return change(value)
    if isinstance(value, list):
        return [map_strings(item, change) for item in value]
    if isinstance(value, dict):
        return {key: map_strings(item, change) for key, item in value.items()}
    return value


def every_phase(content):
    return content.get("phases", [])


# --- n°41. The timed reading contest ------------------------------------------------------------

# « Tu fais : organise un concours de lecture à haute voix chronométré entre 3 LVs [le guide ne précise pas …]. »
CONTEST_TEACHER = re.compile(
    r"^(?P<prefix>(?:Tu fais\s*(?::|—|–)\s*)?)organise un concours de lecture à haute voix chronométré entre "
    r"3 (?P<who>LVs|élèves)\b.*$",
    re.I,
)
# Any pupil line about the contest: « 3 LVs participent au concours … », « Trois LVs lisent …, chronométrés ».
CONTEST_PUPILS = re.compile(
    r"^(?P<prefix>(?:Tu fais\s*(?::|—|–)\s*)?)(?:3|Trois) (?P<who>LVs|élèves)\b.*(?:concours|chronom).*?"
    r"(?P<rest>\s*;\s*les autres écoutent)?\.?(?:\s*\[[^\]]*\])?$",
    re.I,
)
# « de quoi chronométrer le concours de lecture [le guide ne précise pas : lequel] »
TIMER_WHICH = re.compile(r"\s*\[le guide ne précise pas\s*:?\s*lequel\]")
TIMER_ANSWER = " (la plupart des enseignants utilisent leur téléphone)"


def contest_lines(prefix, who, has_text_of_the_day):
    """The inspector's procedure (n°41), in his words."""
    example = " (par exemple le texte du jour)" if has_text_of_the_day else ""
    return [
        f"{prefix}Organise un concours de lecture à haute voix chronométré entre 3 {who} : "
        f"montre à chaque {who[:-1]} un texte court avec des mots familiers{example}.",
        f"Pendant 60 secondes, chaque {who[:-1]} lit le texte à haute voix ; compte les mots correctement lus.",
        "Niveau de réussite : % de mots correctement lus dans les 60 secondes.",
        "Seuil de performance au CP : 25 mots correctement lus par minute.",
    ]


def fix_contest(key, content):
    # Day 5 rereads the week's texts: there is no « texte du jour » to point to.
    has_text_of_the_day = "-J5-" not in key
    for phase in every_phase(content):
        teacher = []
        for line in phase.get("enseignant", []):
            match = CONTEST_TEACHER.match(line)
            if match:
                prefix = match.group("prefix")
                if prefix:
                    prefix = "Tu fais : "
                teacher += contest_lines(prefix, match.group("who"), has_text_of_the_day)
            else:
                teacher.append(line)
        phase["enseignant"] = teacher

        pupils = []
        for line in phase.get("eleves", []):
            match = CONTEST_PUPILS.match(line)
            if match:
                prefix = "Tu fais : " if match.group("prefix") else ""
                rest = " ; les autres écoutent" if match.group("rest") else ""
                who = match.group("who")
                pupils.append(f"{prefix}Trois {who}, l'un après l'autre, lisent le texte à haute voix pendant 60 secondes{rest}.")
            else:
                pupils.append(line)
        phase["eleves"] = pupils

    if re.search(r"chronom", content.get("materiel", "")):
        content["materiel"] = TIMER_WHICH.sub(TIMER_ANSWER, content["materiel"])
    return content


def has_contest(content):
    return any(CONTEST_TEACHER.match(line) for phase in every_phase(content) for line in phase.get("enseignant", []))


# --- n°42. « daaƭ » is right -------------------------------------------------------------------

DAAF_NOTE = re.compile(r"\s*\[à vérifier : le guide imprime « daaf »[^\]]*\]")


def fix_daaf(content):
    content["contenu"] = DAAF_NOTE.sub("", content["contenu"])
    return content


# --- n°43. One objective, one specific objective -------------------------------------------------

KEPT_OA = "Identifier les composantes sonores du langage."
KEPT_OS = "Remplacer, supprimer, ajouter une syllabe, un son dans un mot donné."
OS_LEAD = "Au terme de la séance, l'élève devra être capable de :"
VALIDATE = " (proposition à valider)"


def objective_lines(text):
    return [line.strip() for line in (text or "").split("\n") if line.strip()]


def fix_objectives(identity):
    """The 27 fiches with exactly the S04-J2-s007 pair keep one OA and one OS, validated by the inspector.

    The 21 with the same two OAs but another first OS keep that first OS, still « à valider »: he
    validated the OA, not their OS. Returns None when the identity is neither.
    """
    oas = objective_lines(identity.get("oa"))
    if oas != [KEPT_OA + VALIDATE, "Acquérir globalement des mots fréquents." + VALIDATE]:
        return None
    oses = [line for line in objective_lines(identity.get("os")) if line != OS_LEAD]
    changed = dict(identity)
    changed["oa"] = "\n" + KEPT_OA
    if oses and oses[0] == KEPT_OS + VALIDATE:
        changed["os"] = f"{OS_LEAD}\n{KEPT_OS}"
    else:
        changed["os"] = f"{OS_LEAD}\n{oses[0]}"
    return changed


# « Pointe « pour » [le guide ne précise pas : où le mot est montré ; il figure à la p. 28 …] »
WHERE_SHOWN = re.compile(
    r"\s*\[le guide ne précise pas : où (?:le|les) mots? (?:est|sont) (?:montrés?|écrits?|pointés?|présentés?)"
    r"(?: pour être pointé)?(?P<rest>[^\]]*)\]"
)


def where_the_word_is(match):
    """The inspector: the word to point to is the one cited in the session's contents (n°43)."""
    page = re.search(r"p\. (\d+)", match.group("rest"))
    where = f" ; outil de l'élève, p. {page.group(1)}" if page else ""
    return f" (mot cité dans les contenus de la séance{where})"


def fix_where_shown(content):
    content["phases"] = map_strings(content["phases"], lambda text: WHERE_SHOWN.sub(where_the_word_is, text))
    return content


# --- n°51. « Maman Fanta » is on p. 69 -----------------------------------------------------------

def fix_maman_fanta_page(content):
    """CP Wolof-S10-J4-s026 and its Pulaar sister: the text is on p. 69, not 66."""
    def to_69(text):
        text = re.sub(r"\s*\[à vérifier : (?:le guide imprime aussi « (?:p\.|page) (?:69|66) »|le titre de l'étape imprime « p\. 69 »)\]", "", text)
        text = re.sub(r"\(page 66\)", "(page 69)", text)
        text = re.sub(r"page 66\b", "page 69", text)
        return text
    return map_strings(content, to_69)


# --- n°54. Wolof spelling ----------------------------------------------------------------------

def fix_wolof_spelling(content):
    """« lëkkalaayi » (plural of « lëkkalaayu ») and « gaawantu », as the inspector writes them."""
    def spelled(text):
        text = re.sub(r"\s*\[à vérifier : le guide écrit « Lëkkalekaayi jamono » puis « Lëkkalekaayu jamono »\]", "", text)
        text = re.sub(r"\s*\[à vérifier : le guide écrit « gaawant » ici et « gaawantu » dans l'exercice d'expansion\]", "", text)
        text = re.sub(r"L([ëe])kkalekaay[ui]", r"L\1kkalaayi", text)
        text = re.sub(r"\bgaawant\b", "gaawantu", text)
        return text
    return map_strings(content, spelled)


# --- n°58. The picture is in the French tool, tome 2 --------------------------------------------

FRENCH_TOOL = "outil de l'élève, français, tome 2"


def fix_langage_tool(key, content):
    """CP S18-J4 Langage L2: open the French pupil's tool, tome 2, p. 30 (all three editions)."""
    def french(text):
        text = re.sub(r"\s*\[le guide ne précise pas : quel outil \(L1 ou L2\)\]", f" ({FRENCH_TOOL})", text)
        text = re.sub(r"\s*\[à vérifier : la page 30 n'est pas fournie ; l'image du marché de la leçon 47 est à la p\. 23\]", "", text)
        text = text.replace("Outil de l'élève « Taro – Deftere janngoowo » (CP, Pulaar, tome 2)", "Outil de l'élève, français, tome 2")
        text = text.replace("Fait ouvrir l'outil de l'élève à la page 30.", f"Fait ouvrir l'{FRENCH_TOOL}, à la page 30.")
        text = text.replace("de l'outil de l'LV (voir", f"de l'{FRENCH_TOOL} (voir")
        return text
    return map_strings(content, french)


# --- n°44. Recitation: the comprehension questions are the teacher's choice ----------------------

# These fiches print the guide's own questions and answers: those stay (reviewer's check of n°44).
PRINTED_QUESTIONS = {
    "CP Pulaar-S19-J2-s014", "CP Pulaar-S22-J2-s014", "CP Wolof-S03-J2-s014", "CP Wolof-S17-J2-s014",
    "CI Wolof-S05-J4-s027",
}
QUESTION_NOTE = re.compile(
    r"\[(?:à compléter en (?P<language>pulaar|seereer|wolof)(?:\s*:\s*(?!texte)[^\]]*)?"
    r"|le guide ne précise pas\s*:?\s*(?:les questions|la question|les réponses|la réponse|réponse)[^\]]*)\]"
)
ASKS = re.compile(r"question|Demande\s*:\s*«|^«", re.I)
ANSWERS = re.compile(r"^(?:◊\s*)?(?:Tu fais\W*)?Répond", re.I)


def language_choice(language):
    return f"[à compléter par l'enseignant(e), en {language} : au choix, selon le niveau de la classe et les réalités locales]"


def fix_recitation_questions(key, content, session_language):
    """« Pose des questions … [à compléter en seereer] » → the teacher's choice, in the language of the session.

    Only lines that ask or answer a question: « Demande aux enfants de dire ce qu'ils voient dans l'image
    [à compléter en seereer] » is the picture, not comprehension, and keeps its note.
    """
    if key in PRINTED_QUESTIONS:
        return content

    def choice(match):
        return language_choice(match.group("language") or session_language)

    for phase in every_phase(content):
        phase["enseignant"] = [QUESTION_NOTE.sub(choice, line) if ASKS.search(line) else line for line in phase.get("enseignant", [])]
        phase["eleves"] = [QUESTION_NOTE.sub(choice, line) if ANSWERS.search(line) else line for line in phase.get("eleves", [])]
    return content


# --- n°47 (a). The poet's name is not a verse ---------------------------------------------------

POETS = r"Tristan Klingsor|Claude Roy|Jean de La Fontaines?"
AUTHOR_IN_QUOTE = re.compile(rf"\s*(?:/|—|\.)\s*(?P<poet>{POETS})\.?\s*»")
AUTHOR_AT_END = re.compile(rf"\s*(?:/|—)\s*(?P<poet>{POETS})\.?(?P<fables>\s*\(Fables\))?")
FONTAINES_NOTE = re.compile(r"\s*\[à vérifier : nom de l'auteur, le guide imprime « Jean de La Fontaines »\]")


def poet_name(match):
    return match.group("poet").replace("Fontaines", "Fontaine")


def fix_poet(content):
    content["contenu"] = FONTAINES_NOTE.sub("", content["contenu"])

    def after_the_poem(match):
        fables = ", Fables" if match.group("fables") else ""
        return f" (auteur : {poet_name(match)}{fables})"

    content["contenu"] = AUTHOR_AT_END.sub(after_the_poem, content["contenu"])
    for phase in every_phase(content):
        lines = []
        for line in phase.get("enseignant", []):
            match = AUTHOR_IN_QUOTE.search(line)
            if not match:
                lines.append(line)
                continue
            # « … Des violettes aussi. / Tristan Klingsor » → the poem, then the author on a line of its own.
            lines.append(line[: match.start()] + "." * (not line[: match.start()].endswith((".", "!", "?"))) + " »" + line[match.end():])
            lines.append(f"Auteur : {poet_name(match)}.")
        phase["enseignant"] = lines
    return content


# --- n°47 (b). Recitation: the pupils say which words they know ---------------------------------

KNOWN_WORDS = re.compile(
    r"^(?P<lead>(?:◊\s*)?)Fait ressortir les mots connus(?: (?P<of>du poème|du texte|de la récitation)(?P<title>\s*«[^»]*»)?)?"
    r"(?P<both> et explique les mots inconnus)?\.?\s*(?P<notes>(?:\s*\[(?!à vérifier)[^\]]*\]\.?)*)\s*$"
)
UNKNOWN_WORDS = re.compile(
    r"^(?P<lead>(?:◊\s*)?)Explique les mots inconnus(?: (?:du poème|du texte))?(?P<example>(?:\.\s*Exemple\s*:|,\s*par exemple\s*:)\s*.*?)?"
    r"\.?\s*(?P<notes>(?:\s*\[(?!à vérifier)[^\]]*\]\.?)*)\s*$"
)
PUPILS_KNOWN = re.compile(r"^Donnent les mots connus(?P<both> et participent à l.explication des mots inconnus)?\.$")
PUPILS_UNKNOWN = re.compile(r"^Participent à l.explication des mots inconnus\.$")
ASK_KNOWN = "Demande aux élèves de dire les mots {of} qu'ils connaissent."
ASK_UNKNOWN = ("Demande aux élèves de dire les mots qu'ils ne connaissent pas, puis explique ceux qu'il/elle juge utiles, "
               "selon le niveau des élèves et le contexte local.")
SAY_KNOWN = "Disent les mots {of} qu'ils connaissent."
SAY_UNKNOWN = "Disent les mots qu'ils ne connaissent pas et écoutent l'explication de E."


def fix_known_words(content):
    """The inspector (n°47): the teacher asks which words the pupils know and which they do not."""
    for phase in every_phase(content):
        teacher = []
        # The pupils name the text the way the teacher's line does (« du texte » or « du poème »).
        said_of = "du poème"
        for line in phase.get("enseignant", []):
            known = KNOWN_WORDS.match(line)
            unknown = UNKNOWN_WORDS.match(line)
            if known:
                said_of = known.group("of") or "du poème"
                of = said_of + (known.group("title") or "")
                teacher.append(known.group("lead") + ASK_KNOWN.format(of=of))
                if known.group("both"):
                    teacher.append(known.group("lead") + ASK_UNKNOWN)
            elif unknown:
                example = unknown.group("example") or ""
                example = re.sub(r"^\.?\s*,?\s*(?:Exemple|par exemple)\s*:\s*", "", example).strip()
                teacher.append(unknown.group("lead") + ASK_UNKNOWN + (f" Exemple du guide : {example}." if example else ""))
            else:
                teacher.append(line)
        phase["enseignant"] = teacher

        pupils = []
        for line in phase.get("eleves", []):
            known = PUPILS_KNOWN.match(line)
            if known:
                pupils.append(SAY_KNOWN.format(of=said_of))
                if known.group("both"):
                    pupils.append(SAY_UNKNOWN)
            elif PUPILS_UNKNOWN.match(line):
                pupils.append(SAY_UNKNOWN)
            else:
                pupils.append(line)
        phase["eleves"] = pupils
    return content


# --- n°45 + audit of n°21. The teacher's choice, in its other wordings -----------------------------

# Round 3 caught only « [le guide ne précise pas : lesquels] » after words, pictures or objects. The same
# choice is written a dozen other ways: « Image ou chanson … [le guide ne précise pas : laquelle] »,
# « … images, objets, démonstrations, ou traduction [le guide ne précise pas : lesquels pour chaque mot] ».
WHICH_ONE_VARIANTS = re.compile(
    r"\s*\[le guide ne précise pas\s*:?\s*(?P<what>lequel|laquelle|lesquels|lesquelles|lesquels pour chaque mot|"
    r"quelles? images?(?: ou quels objets| ni quels dessins|, quels objets ou quelles démonstrations| pour «[^»]*»|"
    r" accompagne (?:ce|le) poème(?: «[^»]*»)?| illustre le poème «[^»]*»)?|"
    r"quels objets|quels mots(?: expliquer)?|les mots à expliquer|les explications(?: à donner)?|"
    r"les situations(?: à proposer| et les questions| ni les questions)?|l'image qui accompagne (?:ce|le) poème(?: «[^»]*»)?|"
    r"laquelle pour ce poème|lesquels ni leur explication|les questions à poser sur l'image)\]"
)
ABOUT_CHOICE = re.compile(
    r"Explique|comprendre|image|chanson|comptine|objet|démonstration|vocabulaire|explication|exemple|situation|"
    r"\bnoms\b|actions|dessin|traduction|poème|chant",
    re.I,
)
# What belongs to the lesson, not to the teacher: the letters to copy, the decodable words, a page, a support.
TIED_TO_LESSON = re.compile(
    r"à travailler|étiquette|décodable|lettres|formes? à copier|\bpage\b|support|prénom|non fourni|vie courante|"
    r"bon mot|complément|formes verbales|syllabe|correspond à l'image",
    re.I,
)
PICTURE_OR_SONG_JUST_BEFORE = re.compile(r"(?:image|chanson)[^;\]]{0,60}$", re.I)


def is_teachers_choice(what, before):
    if re.search(r"non fourni|vie courante|prénom|lettres et formes", before[-80:]):
        return False
    if what.startswith("les situations"):
        return True
    if what in ("laquelle", "lequel"):
        # « page des phrases et image de l'Étape 3 [… laquelle] » is a page of the pupil's book, not a choice.
        tied = TIED_TO_LESSON.search(before[-80:]) or re.search(r"phrase", before[-60:], re.I)
        return bool(PICTURE_OR_SONG_JUST_BEFORE.search(before)) and not tied
    return bool(ABOUT_CHOICE.search(before[-120:])) and not TIED_TO_LESSON.search(before[-80:])


def widened_choice(text):
    def replace(match):
        if is_teachers_choice(match.group("what"), text[: match.start()]):
            return " " + CHOICE
        return match.group(0)
    return WHICH_ONE_VARIANTS.sub(replace, text)


def fix_teacher_choice(content):
    return map_strings(content, widened_choice)


# --- n°46, n°53, n°55. Remediation: the teacher chooses what to work on --------------------------

# A note about WHAT to work on (letters, words, sentences, a page, the difficulty, the exercises).
# « [le guide ne précise pas : la conduite de l'étape] » is about HOW, and stays.
WHAT_TO_WORK_ON = re.compile(
    r"\s*\[(?:à compléter|le guide ne précise pas(?:\s*:?\s*(?P<what>[^\]]*))?)\]"
)
# Not WHAT but HOW, HOW LONG or IN WHAT GROUPS: « [le guide ne précise pas : le temps ni les modalités] » stays.
ABOUT_HOW = re.compile(
    r"conduite|comment|découpage|démarche|manipulation|tâche des élèves|paroles|formulation"
    r"|temps|durée|modalit|combien|façon|ce qu.on en fait|par paires",
    re.I,
)
# A pointer the note carries after « ; » is kept: « … ; l'outil de l'élève, p. 87-89 (leçon 55), en propose ».
USEFUL_TAIL = re.compile(r";\s*(?P<tail>[^;]*(?:outil de l.élève|livre|dyades)[^;]*)$")
SYSTEMATIC_STRATEGY = (
    " L'enseignant(e) choisit les lettres, les mots et les phrases à travailler, selon les difficultés de lecture "
    "repérées dans la classe, et prépare les étiquettes avec ces mots."
)
TARGETED_STRATEGY = (
    " L'enseignant(e) identifie les difficultés, constitue les groupes de besoin et le groupe de renforcement, et "
    "s'appuie sur la boîte à outils de remédiation de la Direction de l'Enseignement Élémentaire pour les types "
    "d'exercices et leur mise en œuvre dans la classe."
)


# « la conduite de l'étape ni les lettres à porter sur les étiquettes »: a HOW and a WHAT in one note.
HOW_AND_WHAT = re.compile(r"^(?P<how>.+?)\s+ni\s+(?P<what>.+)$")


def remediation_choice(text):
    def replace(match):
        what = match.group("what") or ""
        # « la difficulté, laissée en blanc dans la démarche » is a WHAT: the word « démarche » is incidental.
        what_for_how = re.sub(r",?\s*laissée? en blanc dans la démarche", "", what)
        both = HOW_AND_WHAT.match(what)
        if both and ABOUT_HOW.search(both.group("how")) and not ABOUT_HOW.search(both.group("what")):
            return " " + REMEDIATION_CHOICE[:-1] + " ; le guide ne précise pas : " + both.group("how") + "]"
        if ABOUT_HOW.search(what_for_how):
            return match.group(0)
        tail = USEFUL_TAIL.search(what)
        if tail:
            # « il » was the guide, which the new note no longer names first.
            pointer = tail.group("tail").strip().replace("il permet aussi", "le guide permet aussi")
            return " " + REMEDIATION_CHOICE[:-1] + " ; " + pointer + "]"
        return " " + REMEDIATION_CHOICE
    return WHAT_TO_WORK_ON.sub(replace, text)


SIDE_BY_SIDE_HOW = re.compile(re.escape(REMEDIATION_CHOICE[:-1]) + r"\]\s*\[le guide ne pr[ée]cise pas\s*:\s*(?P<how>[^\]]*)\]")
# Only a list of single words, « (foof, feso, fasa) »: never a book (« Taro, outil de l'élève ») or a note.
GUIDE_EXAMPLES_THEN_CHOICE = re.compile(
    r"\s*\((?P<examples>[^\W\d_][\w'’-]*(?:\s*,\s*[^\W\d_][\w'’-]*)+)\)\s*" + re.escape(REMEDIATION_CHOICE)
)
SENTENCE_END = re.compile(r"(?<=[.!?])\s+(?=[A-ZÉÈÀ«])")


def one_choice_per_sentence(text):
    """« Étiquettes de lettres [X] ; étiquettes de mots décodables [X] » keeps only the last [X]."""
    sentences = SENTENCE_END.split(text)
    kept = []
    for sentence in sentences:
        count = sentence.count(REMEDIATION_CHOICE)
        for _ in range(count - 1):
            sentence = sentence.replace(" " + REMEDIATION_CHOICE, "", 1)
        kept.append(sentence)
    if kept == sentences:
        return text
    return " ".join(kept)


def tidy_remediation_marks(text):
    text = SIDE_BY_SIDE_HOW.sub(lambda found: REMEDIATION_CHOICE[:-1] + " ; le guide ne précise pas : " + found.group("how") + "]", text)
    # « (foof, feso, fasa) [à compléter …] »: the guide's own examples, kept as examples.
    text = GUIDE_EXAMPLES_THEN_CHOICE.sub(lambda found: " " + REMEDIATION_CHOICE[:-1] + " ; par exemple : " + found.group("examples") + "]", text)
    return one_choice_per_sentence(text)


def fix_remediation(content, kind):
    """The inspector (n°46 systematic, n°53 targeted): the teacher proposes the content, from the class's difficulties."""
    # A line that was only a note (« [le guide ne précise pas : les lettres …] ») must not start with a space.
    content = map_strings(content, lambda text: tidy_remediation_marks(remediation_choice(text)).strip())
    strategy = SYSTEMATIC_STRATEGY if kind == "sys" else TARGETED_STRATEGY
    if strategy.strip() not in content["contenu"]:
        contenu = content["contenu"].rstrip()
        # « Remédiation ciblée [à compléter …] » takes a full stop before the next sentence.
        if contenu.endswith("]"):
            contenu += "."
        content["contenu"] = contenu + strategy
    return content


# --- n°50. Letter-sound lessons rebuilt on the week-15 method --------------------------------------

# Three CP Seereer sessions name « la démarche de la semaine 15 Jour 2 » and were written from week 8's
# transfer-from-Seereer method instead. The inspector: the week-15 method is there (CP Seereer-S15-J2-s007,
# Activité 2), and the fiche must show its key moments. Each is rebuilt from that method with its own
# letters, syllables, words and pages, one row per moment.
CGP_REBUILDS = {
    "CP Seereer-S17-J4-s023": {
        "groups": [("st", "St", "stade"), ("sc", "Sc", "scorpion"), ("sp", "Sp", "spirale")],
        "star_page": 23,
        "syllables": [("st", "i", "sti"), ("sc", "o", "sco"), ("sp", "a", "spa"), ("st", "an", "stan")],
        "words": [("sta", "tue", "statue"), ("sco", "re", "score"), ("spor", "tif", "sportif"), ("spé", "cial", "spécial")],
        "page": 24,
    },
    "CP Seereer-S18-J4-s023": {
        "groups": [("oin", "Oin", "foin"), ("ph", "Ph", "éléphant"), ("th", "Th", "thé")],
        "star_page": 30,
        "syllables": [("l", "oin", "loin"), ("c", "oin", "coin"), ("ph", "é", "phé"), ("th", "a", "tha")],
        "words": [("pho", "to", "photo"), ("re", "coin", "recoin"), ("ther", "mos", "thermos"), ("gra", "phie", "graphie")],
        "page": 31,
    },
    "CP Seereer-S19-J4-s023": {
        "groups": [("oy", "Oy", "noyau"), ("ay", "Ay", "crayon"), ("uy", "Uy", "tuyau")],
        "star_page": 37,
        "syllables": [("oy", "é", "oyé"), ("uy", "a", "uya"), ("ay", "on", "ayon"), ("ay", "é", "ayé")],
        "words": [("cray", "on", "crayon"), ("noy", "au", "noyau"), ("tuy", "au", "tuyau"), ("joy", "eux", "joyeux")],
        "page": 38,
    },
    # The Pulaar sessions name the same method and printed only « Suit la démarche … [non fournie] ».
    "CP Pulaar-S16-J4-s023": {
        "groups": [("cr", "Cr", "crevette"), ("vr", "Vr", "chèvre"), ("fr", "Fr", "frigo"), ("dr", "Dr", "drapeau")],
        "star_page": 16,
        "syllables": [("cr", "i", "cri"), ("fr", "o", "fro"), ("dr", "e", "dre"), ("vr", "a", "vra")],
        "words": [("dra", "mé", "dramé"), ("frè", "re", "frère"), ("cou", "vre", "couvre"), ("crè", "me", "crème")],
        "page": 17,
    },
    "CP Pulaar-S17-J2-s007": {
        "groups": [("pl", "Pl", "plume"), ("bl", "Bl", "cartable"), ("cl", "Cl", "clé"), ("fl", "Fl", "flûte")],
        "star_page": "20-21",
        "syllables": [("pl", "i", "pli"), ("bl", "o", "blo"), ("cl", "a", "cla"), ("fl", "e", "fle")],
        "words": [("ou", "bli", "oubli"), ("pla", "fond", "plafond"), ("gon", "fle", "gonfle"), ("bou", "cle", "boucle")],
        "page": 21,
        "sentence_page": 21,
    },
    "CP Pulaar-S17-J4-s023": {
        "groups": [("st", "St", "stade"), ("sc", "Sc", "scorpion"), ("sp", "Sp", "spirale")],
        "star_page": 23,
        "syllables": [("st", "i", "sti"), ("sc", "o", "sco"), ("sp", "a", "spa"), ("st", "an", "stan")],
        "words": [("sta", "tue", "statue"), ("sco", "re", "score"), ("spor", "tif", "sportif"), ("spé", "cial", "spécial")],
        "page": 24,
        "sentence_page": 24,
    },
    "CP Pulaar-S18-J2-s007": {
        "groups": [("onne", "", "bonbonne"), ("omme", "", "gomme"), ("tion", "", "salutation"), ("tionne", "", "additionne")],
        "star_page": "27-28",
        "syllables": [("b", "onne", "bonne"), ("c", "omme", "comme"), ("p", "omme", "pomme"), ("s", "onne", "sonne")],
        "words": [("ac", "tion", "action"), ("re", "nomme", "renomme"), ("re", "donne", "redonne"), ("sec", "tionne", "sectionne")],
        "page": 28,
        "sentence_page": 28,
    },
    "CP Pulaar-S18-J4-s023": {
        "groups": [("oin", "Oin", "foin"), ("ph", "Ph", "éléphant"), ("th", "Th", "thé")],
        "star_page": 30,
        "syllables": [("l", "oin", "loin"), ("c", "oin", "coin"), ("ph", "é", "phé"), ("th", "a", "tha")],
        "words": [("pho", "to", "photo"), ("re", "coin", "recoin"), ("ther", "mos", "thermos"), ("gra", "phie", "graphie")],
        "page": 31,
        "sentence_page": 31,
    },
    "CP Pulaar-S19-J2-s007": {
        "groups": [("ier", "", "collier"), ("iez", "", "biez"), ("gl", "Gl", "règle")],
        "star_page": "34-35",
        "syllables": [("m", "ier", "mier"), ("gl", "o", "glo"), ("gl", "a", "gla"), ("n", "iez", "niez")],
        "words": [("pal", "mier", "palmier"), ("ai", "gle", "aigle"), ("glou", "ton", "glouton"), ("re", "liez", "reliez")],
        "page": 35,
        "sentence_page": 35,
    },
    "CP Pulaar-S19-J4-s023": {
        "groups": [("oy", "Oy", "noyau"), ("ay", "Ay", "crayon"), ("uy", "Uy", "tuyau")],
        "star_page": 37,
        "syllables": [("oy", "é", "oyé"), ("ay", "on", "ayon"), ("uy", "a", "uya"), ("ay", "é", "ayé")],
        "words": [("cra", "yon", "crayon"), ("tu", "yau", "tuyau"), ("no", "yau", "noyau"), ("jo", "yeux", "joyeux")],
        "page": 38,
        "sentence_page": 38,
    },
}
# What the old rebuild wondered about, now answered by the inspector: the review is that page's « Je lis … ».
REVIEW_PAGE_NOTE = re.compile(r"\s*\[à vérifier : la page \d+ porte aussi les groupes de lettres[^\]]*\]")
WEEK8_NOTE = re.compile(r"\s*\[à vérifier : la démarche jointe à la séance est celle de la Semaine 8\]")


def row(activity, step, moment, teacher, pupils, modality, minutes=None):
    label = f"{step} — {moment}" if moment else step
    return {"activite": activity, "etape": label, "minutes": minutes, "enseignant": teacher, "eleves": pupils, "modalites": modality}


def quoted(items):
    return ", ".join(f"« {item} »" for item in items)


def at_page(page):
    """23 → « à la page 23 »; "20-21" → « aux pages 20-21 »."""
    return f"aux pages {page}" if "-" in str(page) else f"à la page {page}"


def either_of(groups):
    """[oy, ay, uy] → « oy, ay ou uy »."""
    names = [lower for lower, _, _ in groups]
    return ", ".join(names[:-1]) + " ou " + names[-1]


def present_groups(activity, step, spec, minutes):
    groups = spec["groups"]
    pairs = ", ".join(f"{lower} - {upper}" if upper else lower for lower, upper, _ in groups)
    words = ", ".join(word for _, _, word in groups)
    first_group, _, first_word = groups[0]
    page = spec["star_page"]
    return [
        row(activity, step, "Mise en situation", [
            f"Demande à un LV de venir encadrer au tableau « {first_group} », dans le mot « {first_word} ».",
            "Dit : « Nous allons apprendre à lire avec des lettres en français. »",
        ], [
            f"Un LV vient encadrer au tableau « {first_group} », dans le mot « {first_word} ».",
            "Écoutent.",
        ], "Individuel (un LV au tableau), puis collectif", minutes),
        row(activity, step, "Je fais", [
            f"Pointe au tableau et lit les groupes de lettres : {pairs}.",
        ], ["Écoutent E lire les groupes de lettres."], "Collectif"),
        row(activity, step, "Nous faisons", [
            "Dit : « Tous ensemble. »",
            f"Pointe les groupes de lettres {pairs} et les lit avec les LVs.",
        ], [f"Lisent avec E : {pairs}."], "Collectif"),
        row(activity, step, "Tu fais", [
            "Dit : « [Nom de l'LV], pointe et lis les groupes de lettres. » [RX5-10 LVs]",
            f"Dit : « Allez {at_page(page)}. À côté de l'étoile, pointez et lisez les groupes de lettres. »",
            "Dit : « À côté de chaque groupe de lettres, il y a un mot qui le contient. Il est représenté par l'image à côté. Qui peut lire les mots ? »",
            "Demande : « Qui peut donner d'autres mots qui contiennent ces groupes de lettres ? »",
            "Aide les LVs à donner d'autres mots.",
        ], [
            "Un LV à la fois pointe et lit les groupes de lettres (5 à 10 LVs).",
            f"Ouvrent leur outil {at_page(page)}.",
            f"Pointent et lisent, à côté de l'★ : {pairs}.",
            f"Lisent les mots : {words}.",
            f"Donnent d'autres mots qui contiennent {either_of(groups)}, avec l'aide de E.",
        ], "Individuel, puis collectif"),
    ]


def build_and_read(activity, step, spec, unit):
    """Syllables (unit "syllabe") or words (unit "mot"): the week-15 three demonstrations, then together, then alone."""
    if unit == "syllabe":
        items, mark, plural, say_parts = spec["syllables"], "▲", "syllabes", "les sons"
    else:
        items, mark, plural, say_parts = spec["words"], "■", "mots", "les syllabes"
    page = spec["page"]
    first_a, first_b, first = items[0]
    rest_parts = " ; ".join(f"« {a} » – « {b} », « {whole} »" for a, b, whole in items[1:])
    rest = quoted(whole for _, _, whole in items[1:])
    all_items = quoted(whole for _, _, whole in items)
    block = ", ".join(f"{a} {b} {whole}" for a, b, whole in items)
    point = "Pointe et dit" if unit == "syllabe" else "Glisse le doigt sous chaque syllabe et dit"
    silent = "Pointe chaque groupe de lettres en silence, puis glisse son doigt sous la syllabe" if unit == "syllabe" \
        else "Glisse le doigt sous chaque syllabe en silence, puis sous le mot"
    silent_by_pupil = "pointe chaque groupe de lettres en silence, puis glisse son doigt sous la syllabe" if unit == "syllabe" \
        else "glisse le doigt sous chaque syllabe en silence, puis sous le mot,"
    erase = "les lettres" if unit == "syllabe" else "les syllabes"
    head = "Je vais dire les sons dans ma tête et après, je vais lire la syllabe." if unit == "syllabe" \
        else "Je vais dire les syllabes dans ma tête puis, je vais lire le mot."
    head_together = "Nous allons dire les sons dans notre tête et après, nous allons lire la syllabe." if unit == "syllabe" \
        else "Nous allons dire les syllabes dans notre tête puis nous allons lire le mot."
    first_line = "les lettres puis les syllabes" if unit == "syllabe" else "les syllabes puis les mots"
    return [
        row(activity, step, "Je fais", [
            f"{point} : « {first_a} » – « {first_b} ».",
            f"Glisse le doigt sous {'la syllabe' if unit == 'syllabe' else 'le mot'} et dit d'un trait : « {first} ».",
            f"Procède de la même façon avec le reste du bloc {mark} : {rest_parts}.",
            f"Dit : « Maintenant, nous allons lire les {plural}. {head} »",
            f"{silent} et dit d'un trait « {first} ».",
            f"Fait de même pour chaque {unit} de la rangée : {rest}.",
            f"Dit : « Maintenant, je vous montre comment lire {'la syllabe sans dire les sons' if unit == 'syllabe' else 'le mot sans dire les syllabes'} de façon séparée. »",
            f"Efface {erase}, puis glisse son doigt sous {'la syllabe formée' if unit == 'syllabe' else 'le mot formé'} et dit d'un seul trait : « {first} ».",
            f"Fait de même pour chaque {unit} de la rangée : {rest}.",
        ], ["Écoutent et regardent E pointer, glisser le doigt et lire."], "Collectif"),
        row(activity, step, "Nous faisons", [
            "Dit : « Tous ensemble. » Pointe et glisse le doigt.",
            f"Lit avec les LVs {first_line} du bloc {mark} : {block}.",
            f"Dit : « Tous ensemble. On va lire les {plural}. {head_together} »",
            f"{silent} et dit d'un trait avec les LVs « {first} ».",
            f"Fait de même pour chaque {unit} de la rangée : {rest}.",
            f"Dit : « Tous ensemble. Lisons les {plural}. »",
            f"Glisse son doigt sous {'la syllabe' if unit == 'syllabe' else 'le mot'} et dit avec les LVs, en même temps et d'un seul trait : « {first} ».",
            f"Fait de même pour chaque {unit} de la rangée : {rest}.",
        ], [
            f"Lisent avec E {first_line} : {block}.",
            f"Disent {say_parts} dans leur tête, puis disent avec E d'un trait : {all_items}.",
            f"Disent avec E, en même temps et d'un seul trait : {all_items}.",
        ], "Collectif"),
        row(activity, step, "Tu fais", [
            f"Dit : « [Nom de l'LV], dans ton livre, {'pointe et lis les lettres puis les syllabes' if unit == 'syllabe' else 'glisse ton doigt et lis les syllabes puis les mots'}. » [RX3 LVs de manière aléatoire avec le bloc {mark}]",
            f"Dit : « [Nom de l'LV], dis {say_parts} dans ta tête puis glisse ton doigt et lis directement les {plural}. » [RX3 LVs]",
            f"Dit : « [Nom de l'LV], lis les {plural}. » [RX3 LVs]",
        ], [
            f"Un LV {'pointe et lit' if unit == 'syllabe' else 'glisse son doigt et lit'}, dans son livre, {first_line} du bloc {mark} (3 LVs).",
            f"Un LV {silent_by_pupil} et {'la' if unit == 'syllabe' else 'le'} lit d'un trait (3 LVs).",
            f"Un LV glisse son doigt sous {'la syllabe' if unit == 'syllabe' else 'le mot'} et dit d'un seul trait « {first} », puis les autres {plural} (3 LVs).",
        ], "Individuel"),
    ]


def practise_in_groups(activity, step, page, mark, note=""):
    return row(activity, step, "Tu fais", [
        f"Dit : « Mettez-vous en groupes de 2 ou 3. Allez à la page {page}. Mettez le doigt sur le {mark}. À tour de rôle, pointez et lisez chaque rangée. »{note}",
        "Circule entre les groupes.",
        "◊ En cas d'erreur, montre de nouveau la syllabe ou le mot, le lit et le fait relire.",
    ], [
        f"Se mettent en groupes de 2 ou 3 et ouvrent leur outil à la page {page}.",
        f"Mettent le doigt sur le {mark}.",
        "À tour de rôle, pointent et lisent chaque rangée.",
    ], "Petits groupes (2 ou 3)")


def read_sentences(activity, step, spec):
    # The Seereer sessions name no page for the sentences (their contenu already says so); the Pulaar ones do.
    page = spec.get("sentence_page")
    where = f", à la page {page}" if page else ""
    groups = ", ".join(f"« {lower} »" for lower, _, _ in spec["groups"])
    return [
        row(activity, step, "Je fais", [
            f"Dit : « Nous allons lire des phrases, dans le manuel{where}. »",
            "Glisse le doigt et lit la première phrase avec rapidité, précision et expressivité.",
        ], [f"Ouvrent leur manuel{where}.", "Suivent pendant que E lit la première phrase."], "Collectif"),
        row(activity, step, "Nous faisons", [
            "Dit : « Tous ensemble. » Glisse le doigt et lit avec les LVs la première et la deuxième phrase.",
        ], ["Glissent le doigt et lisent avec E la première et la deuxième phrase."], "Collectif"),
        row(activity, step, "Tu fais", [
            "Dit : « Lisez en silence en glissant le doigt sous les phrases pendant que votre camarade lit à haute voix. »",
            "Dit : « [Nom de l'LV], lis la phrase [choix au hasard]. » [RX5 LVs]",
            "Demande aux LVs de donner oralement le sens de chaque phrase.",
            "Appuie la compréhension des LVs en se servant des explications, exemples, images, objets, démonstrations ou traduction.",
            "Dit : « Mettez-vous en groupes de 2 ou 3. À tour de rôle, glissez le doigt et lisez chaque phrase. Puis, indiquez l'image qui correspond à la phrase en disant pourquoi. »",
            "Circule entre les groupes et corrige les LVs au besoin.",
        ], [
            "Lisent en silence en glissant le doigt sous les phrases pendant qu'un LV lit à haute voix.",
            "Un LV lit la phrase que E désigne (5 LVs).",
            "Donnent oralement le sens de chaque phrase.",
            "En groupes de 2 ou 3, à tour de rôle, glissent le doigt et lisent chaque phrase.",
            "Indiquent l'image qui correspond à la phrase et disent pourquoi.",
        ], "Individuel, puis petits groupes (2 ou 3)"),
        row(activity, "Objectivation", None, ["Demande : « Qu'est-ce qu'on vient d'apprendre ? »"],
            [f"Répondent : lire des syllabes, des mots et des phrases avec {groups}."], "Collectif"),
    ]


def rebuild_cgp(key, content):
    spec = CGP_REBUILDS[key]
    phases = content["phases"]
    first_new = next(index for index, phase in enumerate(phases) if (phase.get("activite") or "").startswith("Activité 2"))
    activity = phases[first_new]["activite"]
    minutes = phases[first_new].get("minutes")
    pairs = " – ".join(f"{lower}/ {upper}" if upper else lower for lower, upper, _ in spec["groups"])
    step1 = f"Étape 1 : Présenter les groupes de lettres cibles {pairs}"
    step2 = "Étape 2 : Construire et lire des syllabes avec les groupes de lettres cibles"
    step2b = "Étape 2 (suite) : Construire et lire des mots avec les groupes de lettres cibles"
    step3 = "Étape 3 : Lire des phrases avec les groupes de lettres cibles"
    rows = present_groups(activity, step1, spec, minutes)
    rows += build_and_read(activity, step2, spec, "syllabe")
    rows.append(practise_in_groups(activity, step2, spec["page"], "▲"))
    rows += build_and_read(activity, step2b, spec, "mot")
    # Week 15 practises a ● row here; these sessions print none, so the groups reread the ■ words.
    rows.append(practise_in_groups(activity, step2b, spec["page"], "■"))
    rows += read_sentences(activity, step3, spec)
    content["phases"] = phases[:first_new] + rows
    content = map_strings(content, lambda text: WEEK8_NOTE.sub("", REVIEW_PAGE_NOTE.sub("", text)))
    content["contenu"] = content["contenu"].rstrip() + " Démarche de la semaine 15, jour 2 (Apprentissage de nouvelles lettres)."
    return content


# --- n°50 audit. « The method is not provided » when the guide does provide it ---------------------

# Each of these notes tells the teacher the guide gives no method, when the guide prints it on another
# day (checked page by page). The note becomes a plain reference to that day and page, as round 2 did
# for borrowed methods (« (démarche : voir le guide, semaine 2, jour 1, p. 36) »).
METHOD_ELSEWHERE = {
    "CP Pulaar-S16-J3-s017": (16, 1, 49),
    "CP Pulaar-S17-J2-s009": (15, 2, 18),
    "CP Pulaar-S18-J3-s017": None,  # two notes, two places: see METHOD_ELSEWHERE_BY_TEXT
    "CP Pulaar-S23-J3-s017": (23, 1, 201),
    "CP Seereer-S06-J2-s010": (1, 2, 20),
    "CP Seereer-S08-J4-s026": (1, 4, 41),
    "CP Seereer-S13-J3-s017": (13, 1, 264),
    "CP Seereer-S18-J2-s009": (15, 2, 19),
    "CP Seereer-S18-J4-s025": (15, 4, 39),
    "CP Wolof-S04-J2-s010": (1, 2, 20),
    "CP Wolof-S05-J2-s010": (1, 2, 20),
    "CP Wolof-S07-J4-s024": (1, 4, 41),
    "CP Wolof-S07-J3-s016": (1, 1, 8),
    "CP Wolof-S08-J3-s017": (1, 1, 8),
    "CP Wolof-S16-J2-s009": (15, 2, 19),
    "CP Wolof-S23-J3-s017": (21, 3, 161),
}
METHOD_ELSEWHERE_BY_TEXT = {
    "CP Pulaar-S18-J3-s017": [("étude de texte", (15, 3, 28)), ("stratégie", (18, 1, 89))],
}
NOT_PROVIDED = re.compile(r"\s*\[(?:à vérifier|le guide ne précise pas)\s*:[^\]]*n.est pas fournie[^\]]*\]")
NO_CONDUCT = re.compile(r"\s*\[le guide ne précise pas : la conduite de l.(?:étape|activité)\]")


def method_reference(week, day, page):
    return f" (démarche : voir le guide, semaine {week}, jour {day}, p. {page})"


def where_for(key, note):
    by_text = METHOD_ELSEWHERE_BY_TEXT.get(key)
    if not by_text:
        return METHOD_ELSEWHERE[key]
    for words, place in by_text:
        if words in note:
            return place
    return None


def fix_method_elsewhere(key, content):
    def fix(text):
        found = NOT_PROVIDED.search(text)
        if not found:
            return text
        place = where_for(key, found.group(0))
        if place is None:
            return text
        text = NOT_PROVIDED.sub(method_reference(*place), text, count=1)
        # The conduct of the step is exactly what the referenced method gives.
        return NO_CONDUCT.sub("", text).strip()

    return map_strings(content, fix)


# --- Audit of rounds 1–4: one-off leftovers -----------------------------------------------------

def fix_typos(text):
    """n°2 « Récite le poème trois 3 fois »; « reconnaîssance » (4 CI Seereer fiches); « ]. ; » (7 remediation fiches)."""
    text = text.replace("trois 3 fois", "trois fois").replace("]. ;", "] ;")
    return text.replace("reconnaîssance", "reconnaissance")


def fix_old_borrowed_mark(content):
    """CI Seereer-S04-J2-s010 kept round 2's old mark; the method is the familiarisation of week 1, day 4 (p. 27)."""
    return map_strings(content, lambda text: text.replace(
        " [démarche reprise de la Semaine 1, Jour 4]", " (démarche : voir le guide, semaine 1, jour 4, p. 27)"))


def fix_n22_show_the_word(content):
    """CI Wolof-S09-J1-s006: restore the guide's « Fait montrer le mot ciblé » step, now that the words are the text's."""
    content["contenu"] = content["contenu"].replace(" (absents du texte dicté)", "")
    for phase in every_phase(content):
        if "Fait lire le mot « ekool »." in phase["enseignant"] and phase["enseignant"][-1] == "Fait lire le mot « ekool ».":
            phase["enseignant"].insert(-1, "Fait montrer le mot ciblé (« ekool ») en s'aidant de l'ordre séquentiel des mots dans le texte.")
            phase["eleves"].insert(-1, "Montrent le mot dans le texte.")
    return content


def fix_n24_running(content):
    """n°24 extended to the same lesson in Seereer and Pulaar: the picture shows the girl running."""
    return map_strings(content, lambda text: re.sub(
        r"\s*\[à vérifier : le texte lu dit (?:seulement )?« [^\]]*(?:il ne dit pas qu'elle court|sans dire qu'elle court)\]", "", text))


# n°26: which picture goes with the poem is the teacher's choice.
POEM_PICTURE_NOTE = re.compile(r"\s*\[le guide ne précise pas : quelle image accompagne[^\]]*\]")


def fix_poem_picture(content):
    return map_strings(content, lambda text: POEM_PICTURE_NOTE.sub(" " + CHOICE, text))


# n°27, the 3 fiches written « description de la lettre » without « la », and « lesquelles » on the parts.
LETTER_DESCRIPTION_MARK = re.compile(r"\s*\[à compléter en \w+\s*:\s*(?:la )?description[^\]]*\]")
DESCRIBES_LETTER = re.compile(r"^Décrit (?:la lettre décomposée en verbalisant sa description|à voix haute la lettre décomposée)")
DESCRIBE_WITH_DUCTUS = "Décrit la lettre décomposée en montrant ses parties, au besoin à l'aide du ductus du cahier d'écriture."
# « [le guide ne précise pas : les parties de la lettre nd] » is the same note (CI Pulaar S22 J2 s012).
PARTS_WHICH = re.compile(
    r"(Décompose la lettre[^\[]*parties)\s*\[(?:le guide ne précise pas lesquelles"
    r"|le guide ne précise pas : les parties de la lettre[^\]]*|" + re.escape(CHOICE[1:-1]) + r")\]"
)


def fix_letter_description(text):
    text = PARTS_WHICH.sub(r"\1", text)
    if not LETTER_DESCRIPTION_MARK.search(text):
        return text
    if DESCRIBES_LETTER.match(text):
        return DESCRIBE_WITH_DUCTUS
    return LETTER_DESCRIPTION_MARK.sub("", text)


TOOLBOX = "Boîte à outils de remédiation de la Direction de l'Enseignement Élémentaire"


def fix_toolbox_twice(content):
    """n°31: Matériel names the toolbox inside the note and again at the end (18 fiches)."""
    materiel = content["materiel"]
    if "à l'aide de la boîte à outils" in materiel and materiel.rstrip(". ").endswith(TOOLBOX):
        materiel = re.sub(r"\.?\s*;\s*" + re.escape(TOOLBOX) + r"\.?\s*$", ".", materiel)
        content["materiel"] = materiel.replace("]. .", "].")
    return content


# n°37, carried to the question d that asks the same thing, and to the two sister fiches.
SHOW_WORDS_TEACHER = re.compile(
    r"^(?:Question d : dit|Pose la question d :|Dit la consigne d :) « (?:Caggal nde tar-ɗaa|Ginnaaw nga jàng jukki bi)"
    r"|^Donne (?:quelques|des) mots du texte"
)
SHOW_WORDS_PUPILS = re.compile(r"^Donnent le sens des mots que E (?:leur )?donne\.$")


def fix_n37_sisters(content):
    for phase in every_phase(content):
        phase["enseignant"] = [line for line in phase["enseignant"] if not SHOW_WORDS_TEACHER.search(line)]
        phase["eleves"] = [line for line in phase["eleves"] if not SHOW_WORDS_PUPILS.match(line)]
    return content


def fix_day_and_night(content, identity):
    """CP Pulaar-S15-J4-s030 (n°10/n°26): the French poem went, its OS and its French questions stayed."""
    for phase in every_phase(content):
        if phase["etape"] != "Compréhension":
            continue
        phase["enseignant"] = [line for line in phase["enseignant"] if not re.match(r"^(?:Pose les questions suivantes|« )", line)]
        phase["enseignant"].append("Pose des questions pour faire ressortir l'idée générale du poème " + language_choice("pulaar") + ".")
        phase["eleves"] = [line for line in phase["eleves"] if not re.match(r"^(?:Répondent aux questions :|« )", line)]
        phase["eleves"].append("Répondent aux questions.")
    identity = dict(identity)
    identity["os"] = identity["os"].replace("restituer correctement (Le jour, la nuit)", "restituer correctement le poème choisi")
    return content, identity


def fix_unnamed_step(content):
    """CI Pulaar-S23-J2-s014: the step does have a name, the one printed."""
    for phase in every_phase(content):
        phase["etape"] = re.sub(r"\s*\[le guide ne précise pas : le nom de l.étape\]", "", phase["etape"])
    return content


# --- Audit n°15. « L'enseignant(e) choisit un texte » only where the guide names no text ------------

# Round 2 appended this sentence to every familiarisation fiche's Matériel. It belongs where the guide
# gives nothing to read (« Tableau », or nothing at all); next to « Texte support « Sali » (p. 90-91) »
# or « couverture (p. 1), préface (p. 3) … » it contradicts the guide.
TEXT_CHOICE = "L'enseignant(e) choisit un texte (outil de l'élève ou autre support de la classe)."
NOTHING_TO_READ = re.compile(r"^(?:Tableau\.?)?$")


def fix_text_choice(content):
    materiel = content["materiel"]
    if TEXT_CHOICE not in materiel:
        return content
    before = materiel.replace(TEXT_CHOICE, "").strip()
    if NOTHING_TO_READ.match(before):
        return content
    content["materiel"] = re.sub(r"\s*" + re.escape(TEXT_CHOICE), "", materiel).strip()
    return content


# --- Audit n°17. The silent-reading step: misplaced in 34 fiches, missing in others -----------------

# Round 2 added, after each « build the unit aloud » sequence, the CP guide's « sounds in my head »
# sequence. Two misses, fixed here:
#  1. Where the moments are steps of their own written « … – Je fais » (en dash), the round-2 rule saw no
#     Tu fais step and put « … – Je fais — lire dans sa tête » right after Je fais, before the aloud
#     Nous faisons and Tu fais. It moves after the last Tu fais step of the same name.
#  2. Lines written « Je fais — Pointe … » and one-line sequences (« Je fais : pointe et dit les lettres,
#     puis glisse le doigt sous la syllabe et la dit ») were not recognised as sequences.
MOMENT_IN_STEP = re.compile(r"\s*[–—-]\s*(?:Je fais|Nous faisons|Tu fais)\s*\.?\s*$")
MISPLACED_SILENT = re.compile(r"^(?P<name>.*?)\s*[–-]\s*Je fais\s*—\s*lire dans sa tête$")


def base_step_name(etape):
    """« Étape 1 : Construire … « nj ». – Tu fais » → « Étape 1 : Construire … « nj ». »"""
    name = MOMENT_IN_STEP.sub("", etape or "").strip()
    return re.sub(r"\s+", " ", re.sub(r"\s*:\s*", " : ", name))


def move_misplaced_silent_steps(content):
    phases = content["phases"]
    index = 0
    while index < len(phases):
        found = MISPLACED_SILENT.match(phases[index]["etape"] or "")
        if not found:
            index += 1
            continue
        name = base_step_name(found.group("name"))
        silent = phases.pop(index)
        silent["etape"] = f"{found.group('name').strip()} — lire dans sa tête"
        # The last consecutive step of the same name that is a Tu fais.
        last_tu_fais = None
        for later in range(index, len(phases)):
            if base_step_name(phases[later]["etape"]) != name:
                break
            if re.search(r"Tu fais\s*\.?\s*$", phases[later]["etape"] or ""):
                last_tu_fais = later
        phases.insert((last_tu_fais + 1) if last_tu_fais is not None else index, silent)
        index += 1
    return content


# « Je fais : », « Je fais — », or « (Je fais) » with no separator.
MOMENT_PREFIX = r"(?:\((?:Je fais|Nous faisons|Tu fais)\)\s*|(?:Je fais|Nous faisons|Tu fais)\s*[:—–-]\s*)?"
LETTER_PAIR = re.compile(r"«[^»]+»\s*[–-]\s*«")
SLIDE_UNDER = re.compile(r"^" + MOMENT_PREFIX + r"[Gg]lisse (?:son|le) doigt sous (la syllabe|le mot)")
ONE_LINE_SEQUENCE = re.compile(r"^" + MOMENT_PREFIX + r"pointe et dit les lettres, puis glisse le doigt sous (la syllabe)", re.I)
SPOKEN = re.compile(r"«\s*([^«»]+?)\s*»")
ALREADY_SILENT = re.compile(r"dans (?:ma|ta|sa|notre|votre|leur) tête")
TU_FAIS_LINE = re.compile(r"^\s*\(?Tu fais")
ANY_OTHER_MOMENT = re.compile(r"^\s*\(?(?:Nous faisons|Tu fais)")
JE_FAIS_LINE = re.compile(r"^\s*\(?Je fais")
# Lines that continue a Tu fais: « Interroge … », and a run of « Tu fais — … » lines (CI Seereer S21 J1 s005).
CARRIES_ON_TU_FAIS = re.compile(r"^(?:Interroge|\[RX|Fait lire|Reprend|\(?Tu fais\b)")
GROUP_WORK = re.compile(r"^(?:Tu fais\s*[—–:-]\s*)?(?:En groupes|Se mettent en groupes|À tour de rôle|Ouvrent)")
# A teacher line that starts the book or group work, where a Tu fais run stops (CP Pulaar S01 J1 s002 order).
GROUP_OR_BOOK = re.compile(r"groupes|tour de rôle|Circule|Allez à la page|Mettez le doigt|Ouvrez", re.I)


def silent_teacher_lines(unit, example):
    """The CP guide's wording (CP Pulaar, semaine 1, jour 1), as round 2 wrote it."""
    if unit == "la syllabe":
        said = f"« {example} »" if example else "la syllabe"
        return [
            "Je fais : ◊ dit « Maintenant, nous allons lire les syllabes. Je vais dire les sons dans ma tête et après, je vais lire la syllabe. »",
            f"Pointe chaque lettre en silence, puis glisse son doigt sous la syllabe et dit {said}.",
            "Fait de même avec chaque syllabe de la rangée.",
            "Nous faisons : dit « Tous ensemble. On va lire les syllabes. Nous allons dire les sons dans notre tête et après, nous allons lire la syllabe. »",
            "Pointe chaque lettre en silence, puis glisse son doigt sous la syllabe ; dit avec les LVs chaque syllabe de la rangée.",
            "Tu fais : dit « [Nom de l'LV], dis les sons dans ta tête puis glisse ton doigt et lis directement les syllabes. » [RX3 LVs]",
        ]
    said = f"« {example} »" if example else "le mot"
    return [
        "Je fais : ◊ dit « Maintenant, nous allons lire des mots. Je vais dire les syllabes dans ma tête puis, je vais lire le mot. »",
        f"Glisse le doigt sous chaque syllabe en silence, puis sous le mot et dit d'un trait {said}.",
        "Fait de même avec chaque mot de la rangée.",
        "Nous faisons : dit « Tous ensemble. Nous allons lire des mots. Nous allons dire les syllabes dans notre tête puis nous allons lire le mot. »",
        "Glisse le doigt sous chaque syllabe en silence, puis dit d'un trait avec les LVs chaque mot de la rangée.",
        "Tu fais : dit « [Nom de l'LV], dis les syllabes dans ta tête puis glisse ton doigt et lis directement les mots. » [RX3 LVs]",
    ]


def silent_pupil_lines(unit):
    if unit == "la syllabe":
        return [
            "◊ Disent avec E les sons dans leur tête, puis lisent chaque syllabe.",
            "Un LV à la fois pointe chaque lettre en silence, puis glisse son doigt sous la syllabe et la lit.",
        ]
    return [
        "◊ Disent avec E les syllabes dans leur tête, puis lisent chaque mot d'un trait.",
        "Un LV à la fois glisse le doigt sous chaque syllabe en silence, puis sous le mot, et le lit d'un trait.",
    ]


def after_tu_fais(lines, start):
    """Where a sequence's Tu fais ends, or None when it has none.

    « Je fais — … » on every line of a sequence is still that sequence: only a Je fais AFTER its
    Nous faisons or Tu fais starts the next one.
    """
    seen_other_moment = False
    for index in range(start + 1, len(lines)):
        if seen_other_moment and JE_FAIS_LINE.match(lines[index]):
            return None
        if TU_FAIS_LINE.match(lines[index]):
            end = index + 1
            # The silent block goes after the individual Tu fais, before the book or group work.
            while end < len(lines) and CARRIES_ON_TU_FAIS.match(lines[end]) and not GROUP_OR_BOOK.search(lines[end]):
                end += 1
            return end
        if ANY_OTHER_MOMENT.match(lines[index]):
            seen_other_moment = True
    return None


def first_syllable_printed(teacher):
    """« Syllabes avec « d » imprimées à la page 102 : ■ do dii di … » → « do »."""
    for line in teacher:
        found = re.search(r"[■★▲●]\s*([^\s;,■★▲●]+)", line)
        if found and "imprim" in line:
            return found.group(1)
    return ""


def built_sequences(teacher):
    sequences = []
    for index, text in enumerate(teacher):
        slide = SLIDE_UNDER.match(text)
        if slide and index > 0 and LETTER_PAIR.search(teacher[index - 1]):
            spoken = SPOKEN.findall(text)
            sequences.append((index, slide[1], spoken[-1] if spoken else ""))
            continue
        one_line = ONE_LINE_SEQUENCE.match(text)
        if one_line:
            sequences.append((index, "la syllabe", first_syllable_printed(teacher)))
    return sequences


def insert_pupil_lines(pupils, units):
    """Each block goes after the pupils' « Un LV … » line of its sequence, counted from the last one.

    Counting from the end matters: only the step's last sequence of each kind gets a block, so the
    first « Un LV » line belongs to a row that got none. With no such line, the block goes before the
    first group-work line (« Se mettent en groupes … »), opposite the teacher's block.
    """
    one_at_a_time = [i for i, text in enumerate(pupils) if text.startswith("Un LV")]
    group_work = [i for i, text in enumerate(pupils) if GROUP_WORK.match(text)]
    places = []
    for order, unit in enumerate(units):
        from_end = len(units) - order
        if from_end <= len(one_at_a_time):
            places.append((one_at_a_time[-from_end] + 1, unit))
        elif group_work:
            places.append((group_work[0], unit))
        else:
            places.append((len(pupils), unit))
    # Insert from the bottom up so the earlier positions stay valid.
    for after, unit in sorted(places, key=lambda place: place[0], reverse=True):
        pupils[after:after] = silent_pupil_lines(unit)


def last_sequence_of_each_unit(sequences):
    """Two rows of syllables in one step get ONE silent block, after the last row (CI Wolof S10 J3 s017)."""
    last = {}
    for sequence in sequences:
        last[sequence[1]] = sequence
    return sorted(last.values())


def has_silent_step(content, phase):
    """The step already has its own « … — lire dans sa tête » row (CI Seereer S11 J1 s005)."""
    name = base_step_name(phase.get("etape"))
    for other in every_phase(content):
        other_name = other.get("etape") or ""
        if "dans sa tête" in other_name and base_step_name(other_name.split(" — lire dans sa tête")[0]) == name:
            return True
    return False


BLOCK_STARTS = ("Je fais : ◊ dit « Maintenant, nous allons lire les syllabes.",
                "Je fais : ◊ dit « Maintenant, nous allons lire des mots.")
PUPIL_BLOCK_STARTS = ("◊ Disent avec E les sons dans leur tête", "◊ Disent avec E les syllabes dans leur tête")


def drop_repeats(lines, starts, length):
    """Keeps the first block of each kind; a later one (``length`` lines from its start) is dropped."""
    seen = set()
    kept = []
    skip = 0
    for line in lines:
        if skip:
            skip -= 1
            continue
        start = next((start for start in starts if line.startswith(start)), None)
        if start in seen:
            skip = length - 1
            continue
        if start:
            seen.add(start)
        kept.append(line)
    return kept


def one_silent_block_per_step(content):
    """Round 2 gave a step with two rows of syllables two identical blocks (CI Wolof S10 J3 s017): one is enough."""
    for phase in every_phase(content):
        phase["enseignant"] = drop_repeats(phase.get("enseignant") or [], BLOCK_STARTS, 6)
        if "eleves" in phase:
            phase["eleves"] = drop_repeats(phase["eleves"], PUPIL_BLOCK_STARTS, 2)
    return content


def add_missing_silent_reading(content):
    """Only inline sequences (moments as lines of one step): the fiches round 2 missed are all of that form."""
    for phase in every_phase(content):
        teacher = phase.get("enseignant") or []
        if ALREADY_SILENT.search(" ".join(teacher)) or has_silent_step(content, phase):
            continue
        added = []
        for index, unit, example in reversed(last_sequence_of_each_unit(built_sequences(teacher))):
            insert_at = after_tu_fais(teacher, index)
            if insert_at is None:
                continue
            teacher[insert_at:insert_at] = silent_teacher_lines(unit, example)
            added.insert(0, unit)
        if added:
            insert_pupil_lines(phase.setdefault("eleves", []), added)
    return content


# --- Audit n°4. The word-learning method he gave, carried to the fiches that still lack it ----------

# n°4 (CI Pulaar-S06-J5-s031) set out how words are learned globally: show the word in the text, read it,
# look at it and keep it in mind, « draw » it, put it up in the class, play at recognising it. Thirteen
# CI fiches still print « Fait acquérir globalement les mots : … [le guide ne précise pas : la conduite …] ».
WORDS_WITHOUT_METHOD = re.compile(
    r"^(?P<line>Fait acquérir globalement les mots\b.*?)\.?\s*\[le guide ne précise pas : la conduite de (?:l'activité|l'étape|cette étape[^\]]*|l'acquisition globale(?: de mots| des mots)?)\]\.?$"
)
WORDS_METHOD_PAGE = {"Pulaar": 32, "Seereer": 33, "Wolof": 33}
WORDS_METHOD_TEACHER = [
    "Pour chaque mot : fait montrer le mot dans le texte en s'aidant de l'ordre séquentiel des mots, le fait lire, "
    "demande aux élèves de bien le regarder et de le garder en mémoire, le fait « dessiner », puis l'affiche dans la classe.",
    "Fait jouer à la reconnaissance des mots [à compléter par l'enseignant(e) : jeu au choix] et les fait lire régulièrement, pour renforcement.",
]
WORDS_METHOD_PUPILS = [
    "Pour chaque mot : le montrent dans le texte, le lisent, le regardent bien et essaient de le garder en mémoire, puis le « dessinent ».",
    "Jouent à reconnaître les mots.",
]


def fix_words_method(key, content):
    edition = key.split()[1].split("-")[0]
    reference = f" (démarche : voir le guide, semaine 1, jour 5, p. {WORDS_METHOD_PAGE[edition]})"
    for phase in every_phase(content):
        teacher = []
        found_here = False
        for line in phase["enseignant"]:
            found = WORDS_WITHOUT_METHOD.match(line)
            if not found:
                teacher.append(line)
                continue
            teacher.append(found.group("line").rstrip(" .") + reference + ".")
            teacher += WORDS_METHOD_TEACHER
            found_here = True
        phase["enseignant"] = teacher
        if found_here:
            phase["eleves"] = phase.get("eleves", []) + WORDS_METHOD_PUPILS
    return content


# --- Which rule runs on which fiche --------------------------------------------------------------

HERE = os.path.dirname(os.path.abspath(__file__))
RECITATION_KEYS = set(json.load(open(os.path.join(HERE, "recit-keys.json"))))
REMEDIATION_KIND = json.load(open(os.path.join(HERE, "remediation-kind.json")))
LANGAGE_TOOL_KEYS = {f"CP {edition}-S18-J4-s022" for edition in ("Pulaar", "Seereer", "Wolof")}
MAMAN_FANTA_KEYS = {"CP Wolof-S10-J4-s026", "CP Pulaar-S10-J4-s027"}


# remediation-kind.json was built from the séance's title. 66 remediation séances are titled only
# « Lecture L1/L2 » and say « Activité : Remédiation systématique » in their activity (n°55, CP Wolof S16 J2 s013).
REMEDIATION_IN_ACTIVITY = re.compile(r"Rem[ée]diation (syst[ée]matique|cibl[ée]e)", re.I)


FRENCH_POEM_LABEL_MARK = re.compile(
    r"\[à vérifier : le guide (?:\(p\. \d+\) )?imprime (?:ce|le) (?:texte|poème) en français pour une (?:séance de )?"
    r"[Rr]écitation (?:en )?L1[^\]]*\]"
)
# The 10 French poems kept in an « L1 » slot: the teacher asks about a French poem in French.
FRENCH_POEM_KEPT = {
    f"CI {edition}-{session}"
    for edition in ("Pulaar", "Seereer")
    for session in ("S11-J2-s014", "S13-J2-s018", "S16-J2-s014", "S23-J2-s014")
} | {"CI Pulaar-S21-J2-s014", "CI Seereer-S21-J2-s013"}
IN_NATIONAL_LANGUAGE_MARK = re.compile(r"\s*\[à compléter en (?:pulaar|seereer)\]")


def fix_french_poem_kept(content):
    """No « en pulaar » on a French poem; the image is the teacher's choice, as its Matériel says."""
    def in_french(text):
        text = IN_NATIONAL_LANGUAGE_MARK.sub("", text)
        text = re.sub(r"\[à compléter par l'enseignant\(e\), en (?:pulaar|seereer) : ", "[à compléter par l'enseignant(e) : ", text)
        text = text.replace("[le guide ne précise pas laquelle : la démarche montre l'image qui va avec son propre texte]", CHOICE)
        return text.replace("Grace à elle", "Grâce à elle")
    return map_strings(content, in_french)
FRENCH_POEM_LABEL_NOTE = "[à vérifier : le guide titre cette récitation « L1 », mais le guide wolof donne ce poème en L2 la même semaine]"


# Titled « Écriture L2 » with « (remédiation ciblée) » only in its text, so neither list catches it.
REMEDIATION_KIND_EXTRA = {"CP Pulaar-S11-J4-s029": "cib"}


def remediation_kind(key, entry):
    """« sys » or « cib » for a remediation séance, else None."""
    if key in REMEDIATION_KIND:
        return REMEDIATION_KIND[key]
    if key in REMEDIATION_KIND_EXTRA:
        return REMEDIATION_KIND_EXTRA[key]
    source = json.load(open(entry["input"]))
    titles = [activity.get("title", "") for activity in source.get("activities", [])]
    found = REMEDIATION_IN_ACTIVITY.search(" ".join([source.get("discipline", ""), *titles]))
    if not found:
        return None
    return "sys" if found.group(1).lower().startswith("syst") else "cib"


def session_language(entry):
    """The language a recitation is said in: the edition's for an L1 session, French for an L2 one."""
    source = json.load(open(entry["input"]))
    if source.get("language") == "L2":
        return "français"
    return source["header"]["edition"].lower()


# The inspector read these and asked for nothing (n°48, 49, 52, 56, 57, 59, 60): they stay as he
# approved them, even where a rule written for the other fiches would reword a line.
APPROVED_AS_IS = {
    "CP Seereer-S08-J5-s035", "CP Seereer-S12-J5-s033", "CP Wolof-S10-J5-s035", "CP Wolof-S17-J2-s006",
    "CP Wolof-S18-J3-s017", "CP Wolof-S21-J4-s030", "CP Wolof-S22-J2-s011",
}


def rules_for(key, entry):
    """(name, fix) pairs in the order they run; each fix takes the fiche and returns it."""
    if key in APPROVED_AS_IS:
        return []
    grade = key.split()[0]
    rules = []
    if grade == "CP":
        rules.append(("n41-contest", lambda content: fix_contest(key, content)))
        rules.append(("n43-where-shown", fix_where_shown))
    if key == "CP Seereer-S02-J2-s009":
        rules.append(("n42-daaf", fix_daaf))
    if key in MAMAN_FANTA_KEYS:
        rules.append(("n51-page-69", fix_maman_fanta_page))
    if key == "CP Wolof-S13-J3-s020":
        rules.append(("n54-spelling", fix_wolof_spelling))
    if key in LANGAGE_TOOL_KEYS:
        rules.append(("n58-french-tool", lambda content: fix_langage_tool(key, content)))
    if key in RECITATION_KEYS:
        language = session_language(entry)
        rules.append(("n44-questions", lambda content: fix_recitation_questions(key, content, language)))
        rules.append(("n47-poet", fix_poet))
        rules.append(("n47-known-words", fix_known_words))
    kind = remediation_kind(key, entry)
    if kind:
        rules.append(("n46-remediation", lambda content: fix_remediation(content, kind)))
    if key in CGP_REBUILDS:
        rules.append(("n50-cgp-rebuild", lambda content: rebuild_cgp(key, content)))
    if key in METHOD_ELSEWHERE:
        rules.append(("n50-method-elsewhere", lambda content: fix_method_elsewhere(key, content)))
    # The audit's leftovers.
    rules.append(("audit-typos", lambda content: map_strings(content, fix_typos)))
    rules.append(("audit-n27-letter", lambda content: map_strings(content, fix_letter_description)))
    # n°10: in 8 CI fiches the mark asks for a national-language version of a French poem. The Wolof guide
    # gives the same poem as the L2 recitation that week, so the doubt is the « L1 » label, not the poem.
    # The French-poem restore (FRENCH_POEM_KEPT) is not run: these fiches keep round 4's
    # « poème en pulaar/seereer de son choix », as the inspector asked at n°26 (decided 2026-12-25).
    rules.append(("audit-n10-label", lambda content: map_strings(content, lambda text: FRENCH_POEM_LABEL_MARK.sub(FRENCH_POEM_LABEL_NOTE, text))))
    # n°9: the teacher's guide prints « Accaa e Eccen », the pupil's book « Accaa e Ceedel », as the
    # inspector wrote it; pupils read the book (CI Pulaar S17 J4 s024 and J5 s031).
    rules.append(("audit-n9-pupil-book", lambda content: map_strings(content, lambda text: text.replace("Accaa e Eccen", "Accaa e Ceedel"))))
    rules.append(("audit-n26-picture", fix_poem_picture))
    rules.append(("audit-n31-toolbox", fix_toolbox_twice))
    rules.append(("audit-n15-text-choice", fix_text_choice))
    if grade == "CI":
        rules.append(("audit-n17-silent-moved", move_misplaced_silent_steps))
        rules.append(("audit-n17-silent-added", add_missing_silent_reading))
        rules.append(("audit-n17-one-block", one_silent_block_per_step))
        rules.append(("audit-n4-words-method", lambda content: fix_words_method(key, content)))
    if key in AUDIT_ONE_OFF:
        name, fix = AUDIT_ONE_OFF[key]
        rules.append((name, fix))
    # Last: an earlier rule may write a note this one should leave alone.
    rules.append(("n45-teacher-choice", fix_teacher_choice))
    return rules


AUDIT_ONE_OFF = {
    "CI Seereer-S04-J2-s010": ("audit-old-mark", fix_old_borrowed_mark),
    "CI Wolof-S09-J1-s006": ("audit-n22-show-word", fix_n22_show_the_word),
    "CI Seereer-S10-J4-s023": ("audit-n24-running", fix_n24_running),
    "CI Pulaar-S10-J4-s023": ("audit-n24-running", fix_n24_running),
    "CP Pulaar-S21-J1-s002": ("audit-n37-question-d", fix_n37_sisters),
    "CP Wolof-S21-J1-s002": ("audit-n37-question-d", fix_n37_sisters),
    "CP Pulaar-S21-J3-s017": ("audit-n37-question-d", fix_n37_sisters),
    "CI Pulaar-S23-J2-s014": ("audit-n10-step-name", fix_unnamed_step),
}
# Rules that also change the fiche's header (OA/OS): (name, fix(content, identity) → (content, identity)).
IDENTITY_ONE_OFF = {
    "CP Pulaar-S15-J4-s030": ("audit-n10-day-night", fix_day_and_night),
}


def changed_by(fix, content):
    before = json.dumps(content, ensure_ascii=False, sort_keys=True)
    copy = json.loads(before)
    after = fix(copy)
    return after, json.dumps(after, ensure_ascii=False, sort_keys=True) != before


def apply_rules(key, entry, content, identity):
    names = []
    for name, fix in rules_for(key, entry):
        content, changed = changed_by(fix, content)
        if changed:
            names.append(name)
    if key in IDENTITY_ONE_OFF:
        name, fix = IDENTITY_ONE_OFF[key]
        content, identity = fix(content, identity)
        names.append(name)
    rewrites_objectives = key.startswith("CP ") and key not in APPROVED_AS_IS
    new_identity = fix_objectives(identity) if rewrites_objectives else None
    if new_identity is not None and new_identity != identity:
        names.append("n43-objectives")
        identity = new_identity
    return content, identity, names


def main(manifest_path, identities_path, out_dir):
    manifest = json.load(open(manifest_path))
    identities = json.load(open(identities_path))
    new_manifest, changed_manifest, report = [], [], {}

    for entry in manifest:
        key = f"{entry['grade']} {entry['name']}"
        content = json.load(open(entry["fixed"]))
        content, identities[key], rules = apply_rules(key, entry, content, identities[key])
        if not rules:
            new_manifest.append(entry)
            continue
        target = os.path.join(out_dir, entry["grade"], entry["name"] + ".json")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        json.dump(content, open(target, "w"), ensure_ascii=False, indent=1)
        moved = {**entry, "fixed": os.path.abspath(target)}
        new_manifest.append(moved)
        changed_manifest.append(moved)
        report[key] = rules

    json.dump(new_manifest, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    json.dump(changed_manifest, open(os.path.join(out_dir, "changed-manifest.json"), "w"), ensure_ascii=False)
    json.dump(identities, open(os.path.join(out_dir, "identities.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(out_dir, "report.json"), "w"), ensure_ascii=False, indent=1)
    tally = collections.Counter((key.split()[0], rule) for key, rules in report.items() for rule in rules)
    print(len(changed_manifest), "fiches changed;", sorted(tally.items()))


if __name__ == "__main__":
    main(*sys.argv[1:4])
