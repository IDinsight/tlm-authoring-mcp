#!/usr/bin/env python3
"""
Corrections from the inspector's third round of reviews (n°19–30, 2026-12-24), applied with no model.

Rules applied to every fiche they concern:
  A. Teacher's choice (n°21, 24, 28). Where the guide names no words, pictures or objects (« Explique
     les mots inconnus [le guide ne précise pas lesquels] »), the teacher chooses them: the note becomes
     « (au choix de l'enseignant(e), selon le niveau de la classe et les réalités locales) ».
  B. Remediation (n°25). The OA lists the palier's reading OAs, among which the teacher places the
     difficulties; the OS is the teacher's to write; the support is the DEE toolbox.
  C. French poem in an L1 recitation (n°26). The guide's mistake: the fiche asks for an L1 poem chosen
     by the teacher and no longer prints the French verses.
  D. Writing (n°27). « Show the parts of the letter » is enough: the « à compléter : la description »
     notes go, and the description line points at the writing book's ductus.
One-off corrections on the fiche reviewed: n°20, 22, 24, 29.

Usage: apply-review-rules-3.py <manifest.json> <identities.json> <official-wording.json> <out-dir>
Writes <out-dir>/<grade>/<name>.json for each fiche changed, <out-dir>/manifest.json (every fiche),
<out-dir>/changed-manifest.json (only those changed), <out-dir>/identities.json and report.json.
"""
import collections
import copy
import json
import os
import re
import sys


def tolerant(pattern):
    """Let a pattern written with plain spaces around « : » and inside « » match the fiches' spaces."""
    return pattern.replace(" : ", r"\s*:\s*").replace("« ", r"«\s*").replace(" »", r"\s*»")


def map_strings(value, fix):
    """Apply fix to every string inside a fiche's content."""
    if isinstance(value, str):
        return fix(value)
    if isinstance(value, list):
        return [map_strings(item, fix) for item in value]
    if isinstance(value, dict):
        return {key: map_strings(item, fix) for key, item in value.items()}
    return value


# --- A. Teacher's choice ---------------------------------------------------------------------

WHICH_ONES = re.compile(r"\s*\[le guide ne précise pas\s*:?\s*(?:lesquels|lesquelles|mots à expliquer)\]")
# What the note must be about: words, names, pictures, objects, demonstrations, remediation exercises.
ABOUT_CHOICE = re.compile(r"image|objet|démonstration|vocabulaire|\bmots?\b|\bnoms\b|dessin|remédiation", re.I)
# Letters or decodable words « à travailler » belong to the lesson, not to the teacher's choice.
TIED_TO_LESSON = re.compile(r"à travailler|étiquette|décodable", re.I)
# Written as « [à compléter …] » so the fiche keeps its dotted lines for the teacher to note the choice.
CHOICE = " [à compléter par l'enseignant(e) : au choix, selon le niveau de la classe et les réalités locales]"
REMEDIATION_CHOICE = " [à compléter par l'enseignant(e), selon les difficultés repérées chez les élèves]"


def teacher_choice(text):

    def replace(match):
        before = text[: match.start()]
        if not ABOUT_CHOICE.search(before) or TIED_TO_LESSON.search(before[-80:]):
            return match.group(0)
        return REMEDIATION_CHOICE if "remédiation" in before.lower() else CHOICE

    return WHICH_ONES.sub(replace, text)


# --- B. Remediation --------------------------------------------------------------------------

REMEDIATION_OA_MARK = "objectif de la remédiation"
REMEDIATION_NOTES = re.compile(
    r"\s*\[le guide ne précise pas\s*:\s*(?:le contenu de la remédiation|l'objet de la remédiation|"
    r"la difficulté diagnostiquée|l'objectif de la remédiation)\]"
)
# Spelled out: « DEE » alone is coloured as a Wolof word (« dee ») by the fiche's language colours.
DEE_TOOLBOX = "Boîte à outils de remédiation de la Direction de l'Enseignement Élémentaire."
OS_BY_TEACHER = (
    "Au terme de la séance, l'élève devra être capable de : "
    "[à compléter par l'enseignant(e), selon les difficultés repérées chez les élèves]"
)
LISTENING_OA = "Écouter et comprendre"  # left out of the inspector's palier-2 list


def remediation_oa(official, palier_number):
    reading = official["paliers"][str(palier_number)]["objectives"]["lecture"]
    goals = [goal for goal in reading if not goal.startswith(LISTENING_OA)]
    listed = " ; ".join(f"« {goal} »" for goal in goals)
    return f"L'enseignant(e) situe les difficultés des élèves parmi les OA du palier {palier_number} : {listed}."


def fix_remediation(content, identity, official):
    identity = {**identity}
    identity["oa"] = remediation_oa(official, identity["palier"]["number"])
    identity["os"] = OS_BY_TEACHER
    content = map_strings(content, lambda text: REMEDIATION_NOTES.sub(REMEDIATION_CHOICE, text))
    materiel = content.get("materiel", "").strip()
    if "Enseignement Élémentaire" not in materiel:
        content["materiel"] = f"{materiel} ; {DEE_TOOLBOX}" if materiel else DEE_TOOLBOX
    return content, identity


# --- C. French poem in an L1 recitation ------------------------------------------------------

# Found by hand from the guide (see rev3 notes): an L1 recitation whose poem is French.
FRENCH_POEM_IN_L1 = {
    "CI Pulaar-S11-J2-s014", "CI Pulaar-S13-J2-s018", "CI Pulaar-S16-J2-s014", "CI Pulaar-S18-J2-s014",
    "CI Pulaar-S21-J2-s014", "CI Pulaar-S22-J2-s014", "CI Pulaar-S23-J2-s014",
    "CI Seereer-S11-J2-s014", "CI Seereer-S13-J2-s018", "CI Seereer-S16-J2-s014", "CI Seereer-S18-J2-s014",
    "CI Seereer-S21-J2-s013", "CI Seereer-S23-J2-s014", "CI Wolof-S18-J2-s014", "CP Pulaar-S15-J4-s030",
}
FRENCH_WORDS = re.compile(r"\b(le|la|les|un|une|de|du|des|et|mon|ma|je|il|est|dans|pour|toi|me|qui)\b", re.I)
QUOTED = re.compile(r"\s*(?::|—|–)?\s*«[^«»]*(?:«[^«»]*»[^«»]*)*»")
FRENCH_POEM_MARK = re.compile(r"\s*\[à vérifier\s*:\s*le guide imprime ce (?:poème|texte) en français[^\]]*\]")
# Only a line that recites or names the poem quotes its verses; « Qui parle dans ce texte ? » stays.
QUOTES_VERSES = re.compile(r"vers|texte|récit|poème", re.I)


def is_verse(quote):
    """A quoted bit of the French poem: several lines (« … / … ») or mostly French words."""
    inner = quote[quote.index("«") + 1 : quote.rindex("»")]
    words = inner.split()
    return "/" in inner or (len(words) >= 3 and len(FRENCH_WORDS.findall(inner)) / len(words) > 0.1)


MARK = re.compile(r"\[[^\]]*\]")
LEFT_JOINERS = re.compile(r"(?:\s*(?:;|,|\bou\b))+\s*$")


def drop_verses_outside_marks(text):
    """« au besoin : « A Marie ma sœur » ou « A Marie … » » → « au besoin »; marks are kept apart."""
    pieces, last = [], 0
    for mark in MARK.finditer(text):
        pieces.append(QUOTED.sub(lambda m: "" if is_verse(m.group(0)) else m.group(0), text[last : mark.start()]))
        # « [à compléter : les questions sur « Mon école »] » now asks about the teacher's poem.
        pieces.append(QUOTED.sub(lambda m: " le poème", mark.group(0)))
        last = mark.end()
    pieces.append(QUOTED.sub(lambda m: "" if is_verse(m.group(0)) else m.group(0), text[last:]))
    return "".join(pieces)


def drop_french_verses(text):
    """« Récite les deux premiers vers : « A Mari, ma sœur, … » » → « Récite les deux premiers vers. »"""
    text = FRENCH_POEM_MARK.sub("", text)
    if not QUOTES_VERSES.search(QUOTED.sub("", text)):
        return text
    cut = drop_verses_outside_marks(text)
    if cut == text:
        return text
    # What the cut verses leave behind: « le poème « Le petit frère » » and « … : « … », puis, jusqu'à ».
    cut = cut.replace("le poème le poème", "le poème").replace(", puis, jusqu", " jusqu")
    ends_with_mark = cut.rstrip().endswith("]")
    cut = cut.rstrip()
    if not ends_with_mark:
        cut = LEFT_JOINERS.sub("", cut)
        if not cut.endswith((".", "?", "!")):
            cut = cut.rstrip(":").rstrip() + "."
    return cut


def fix_french_poem(content, language):
    # The header (CB, OA, OS) never quotes the poem; only the steps do.
    content["phases"] = map_strings(content["phases"], drop_french_verses)
    chosen = f"[à compléter par l'enseignant(e) : poème en {language} de son choix]"
    content["contenu"] = f"Récitation L1 : {chosen} (le guide donne ici un poème en français)."
    content["materiel"] = f"Texte du poème en {language} choisi par l'enseignant(e)."
    return content


# --- D. Writing ------------------------------------------------------------------------------

DESCRIPTION_MARK = re.compile(r"\s*\[à compléter en \w+\s*:\s*la description[^\]]*\]")
DESCRIBES_LETTER = re.compile(r"^Décrit (?:la lettre décomposée en verbalisant sa description|à voix haute la lettre décomposée)")
DESCRIBE_WITH_DUCTUS = "Décrit la lettre décomposée en montrant ses parties, au besoin à l'aide du ductus du cahier d'écriture"


def fix_writing(text):
    if not DESCRIPTION_MARK.search(text):
        return text
    if DESCRIBES_LETTER.match(text):
        return DESCRIBE_WITH_DUCTUS + "."
    return DESCRIPTION_MARK.sub("", text)


# --- One-off corrections ---------------------------------------------------------------------

def fix_n20(content):
    """Seereer S18 J4: « féliciter quelqu'un » is not in the text; the picture does show the toilets."""
    def fix(text):
        text = re.sub(tolerant(r"\s*\[à vérifier : « féliciter quelqu'un »[^\]]*\]"), "", text)
        text = re.sub(tolerant(r"\s*\[à vérifier : l'image de la p\. 46[^\]]*\]"), "", text)
        text = text.replace("nettoyer, fumée et féliciter quelqu'un", "nettoyer et fumée")
        return text.replace("ccommençons", "commençons")
    return map_strings(content, fix)


N22_TEXT_WORDS = "fan, la, ja, bi, féete, mu ngi, ci, ginnaaw"


def fix_n22(content):
    """Wolof S09 J1: « laaj »; « ekool » as the target word; the words to learn are the text's."""
    def fix(text):
        text = text
        text = text.replace("Mu ngi koy laay minise bi", "Mu ngi koy laaj minise bi")
        text = re.sub(tolerant(r"\s*\[à vérifier : le guide écrit « laay »[^\]]*\]"), "", text)
        text = re.sub(tolerant(r"\s*\[à vérifier : le guide écrit « jumtukaayi njàng »[^\]]*\]"), "", text)
        text = re.sub(tolerant(r"\s*\[le guide ne précise pas : la conduite du jeu\]"), " [à compléter par l'enseignant(e) : jeu au choix]", text)
        text = re.sub(r"«(\s*)moo(\s*)»", r"«\1ekool\2»", text)
        text = text.replace("moo, bii, ba, Badu Ndaw, Maam Ndeene, lii, am, saag, ko, dàll", "ekool, " + N22_TEXT_WORDS)
        text = text.replace("bii, ba, Badu Ndaw, Maam Ndeene, lii, am, saag, ko, dàll", N22_TEXT_WORDS)
        return text
    content = map_strings(content, fix)
    for phase in content["phases"]:
        # « Pour « bii » : [… absent du texte] »: the words now come from the text itself.
        phase["enseignant"] = [line for line in phase["enseignant"] if not re.search(r"absent du texte\]", line)]
    return content


def fix_n24(content):
    """Wolof S10 J4: the picture shows Fana running."""
    return map_strings(content, lambda text: re.sub(tolerant(r"\s*\[à vérifier : le texte lu dit seulement[^\]]*\]"), "", text))


N29_QUESTIONS = ("Kan ci yéen moo am ay mala këram", "Ndax am na ci bu ni mel", "Ayca wax ñu ni mu mel")


def fix_n29(content):
    """Wolof S21 J4: the last three questions of step 3 are not about the text."""
    for phase in content["phases"]:
        phase["enseignant"] = [line for line in phase["enseignant"] if not any(q in line for q in N29_QUESTIONS)]
        phase["eleves"] = [line for line in phase["eleves"] if line != "Racontent leur expérience personnelle."]
    return content


ONE_OFF = {
    "CI Seereer-S18-J4-s023": fix_n20,
    "CI Wolof-S09-J1-s006": fix_n22,
    "CI Wolof-S10-J4-s023": fix_n24,
    "CI Wolof-S21-J4-s025": fix_n29,
}

LANGUAGE = {"Pulaar": "pulaar", "Seereer": "seereer", "Wolof": "wolof"}


def apply_rules(key, edition, content, identity, official):
    """Returns the fiche's new content, new identity and the names of the rules that changed it."""
    changed = []
    before = json.dumps(content, ensure_ascii=False)

    if key in ONE_OFF:
        content = ONE_OFF[key](content)
        changed.append("oneOff")
    if key in FRENCH_POEM_IN_L1:
        content = fix_french_poem(content, LANGUAGE[edition])
        changed.append("frenchPoem")
    if REMEDIATION_OA_MARK in identity.get("oa", ""):
        content, identity = fix_remediation(content, identity, official)
        changed.append("remediation")

    step = json.dumps(content, ensure_ascii=False)
    content = map_strings(content, teacher_choice)
    if json.dumps(content, ensure_ascii=False) != step:
        changed.append("teacherChoice")
    step = json.dumps(content, ensure_ascii=False)
    content = map_strings(content, fix_writing)
    if json.dumps(content, ensure_ascii=False) != step:
        changed.append("writing")

    if json.dumps(content, ensure_ascii=False) == before and "remediation" not in changed:
        return content, identity, []
    return content, identity, changed


def main(manifest_path, identities_path, official_path, out_dir):
    manifest = json.load(open(manifest_path))
    identities = json.load(open(identities_path))
    official = json.load(open(official_path))
    new_identities = copy.deepcopy(identities)
    new_manifest, changed_manifest, report = [], [], {}

    for entry in manifest:
        key = f"{entry['grade']} {entry['name']}"
        content = json.load(open(entry["fixed"]))
        content, identity, rules = apply_rules(key, entry["edition"], content, identities[key], official)
        if not rules:
            new_manifest.append(entry)
            continue
        target = os.path.join(out_dir, entry["grade"], entry["name"] + ".json")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        json.dump(content, open(target, "w"), ensure_ascii=False, indent=1)
        new_identities[key] = identity
        moved = {**entry, "fixed": os.path.abspath(target)}
        new_manifest.append(moved)
        changed_manifest.append(moved)
        report[key] = rules

    json.dump(new_manifest, open(os.path.join(out_dir, "manifest.json"), "w"), ensure_ascii=False)
    json.dump(changed_manifest, open(os.path.join(out_dir, "changed-manifest.json"), "w"), ensure_ascii=False)
    json.dump(new_identities, open(os.path.join(out_dir, "identities.json"), "w"), ensure_ascii=False)
    json.dump(report, open(os.path.join(out_dir, "report.json"), "w"), ensure_ascii=False, indent=1)
    tally = collections.Counter((key.split()[0], rule) for key, rules in report.items() for rule in rules)
    print(len(changed_manifest), "fiches changed;", sorted(tally.items()))


if __name__ == "__main__":
    main(*sys.argv[1:5])
