#!/usr/bin/env python3
"""
Read which words a teacher's guide prints in its national-language colour.

The guides set the national language apart by colour (Pulaar orange-red, Wolof green, Seereer amber),
and the inspecteur asked the fiches to do the same. The text read into the graph lost the colours, so
this reads them from the PDF itself. render-fiches.mjs (--guide-colours) then colours the same words.

Usage: read-guide-colours.py <grade: CI|CP> <edition: Pulaar|Wolof|Seereer> <out.json> <guide.pdf>…
Writes {colour, national: {words, pairs}, french: {words, pairs}}, over all the volumes given; a pair is two
neighbouring words. There are no page numbers on purpose: the guides exist in several printings that
put the same lesson on different pages, and a fiche may come from another one. Needs poppler's pdftohtml.
"""
import html
import json
import re
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path

# The two volumes of a guide do not always use the same shade; the first one listed is what the fiches print.
NATIONAL_LANGUAGE_COLOURS = {
    ("CI", "Pulaar"): ["#e84910", "#eb5765", "#e8142e"],
    ("CI", "Wolof"): ["#3fa535"],
    ("CI", "Seereer"): ["#ee9800", "#be7c00"],
    ("CP", "Pulaar"): ["#962c1e", "#9e2405"],
    ("CP", "Wolof"): ["#007735", "#007b2d", "#007635", "#1b773b"],
    ("CP", "Seereer"): ["#8f5f29", "#8f602a", "#885e32"],
}
# The CI Pulaar guide prints these French headings in the same colour as the Pulaar.
FRENCH_HEADINGS = re.compile(r"\s*(Mise\s+en\s+situation|Expérience\s+d.apprentissage|Objectivation)\b")
WORD = re.compile(r"[^\W\d_]+(?:['-][^\W\d_]+)*")


def words_of(text):
    """The same normalisation as wordsIn() in first-language.mjs: the two must agree."""
    plain = unicodedata.normalize("NFC", text).replace("’", "'").lower()
    whole = re.sub(r"(?<=\w)- (?=\w)", "-", plain)  # « cikku- ɗon », a word the PDF cut at its hyphen
    return WORD.findall(whole)


def pdf_to_xml(pdf):
    with tempfile.TemporaryDirectory() as folder:
        out = Path(folder) / "guide"
        subprocess.run(["pdftohtml", "-xml", "-i", "-q", pdf, str(out)], check=True)
        return out.with_suffix(".xml").read_text(encoding="utf8")


def vocabulary(words):
    pairs = {f"{first} {second}" for first, second in zip(words, words[1:])}
    return {"words": sorted(set(words)), "pairs": sorted(pairs)}


def main():
    grade, edition, out, *pdfs = sys.argv[1:]
    shades = NATIONAL_LANGUAGE_COLOURS[(grade, edition)]
    # Neighbouring chunks of one colour are read as one text, so a pair cut by a line end still counts.
    national, french = [], []
    for pdf in pdfs:
        xml = pdf_to_xml(pdf)
        font_colour = dict(re.findall(r'<fontspec id="(\d+)"[^>]*color="(#\w+)"', xml))
        for font, chunk in re.findall(r'<text [^>]*font="(\d+)"[^>]*>(.*?)</text>', xml, re.S):
            text = html.unescape(re.sub(r"<.*?>", "", chunk))
            in_colour = font_colour[font].lower() in shades and not FRENCH_HEADINGS.match(text)
            (national if in_colour else french).extend(words_of(text))

    result = {"colour": shades[0].upper(), "national": vocabulary(national), "french": vocabulary(french)}
    Path(out).write_text(json.dumps(result, ensure_ascii=False), encoding="utf8")
    print(f"{grade} {edition}: {len(national)} words in colour, {len(french)} in another colour")


if __name__ == "__main__":
    main()
