"""Print, as JSON, two printing habits of a teacher's guide that its plain-text layout gets wrong.

convert-reading-guide.mjs reads the guide's text with pdftotext, which knows nothing of fonts
or of text printed twice. Two things come out wrong, and only the PDF's characters can
tell them apart from real text:

- A bullet drawn as the letter "y" in the Wingdings font reads as a "y". A real "y" (the
  syllable tables' "y u yu", a word starting with y) is in the text font, so the font
  is what tells them apart. For each bullet we give the word printed after it, which is
  how the converter finds that "y" in the layout text.
- A heading drawn over an older wording of itself, a few points to the right (Wolof,
  Balant and Saafi-Saafi tome 1 p.78: "spatiaux et temporels" over "spatio et
  temporels"), reads as two interleaved copies spread over several lines. We give the
  line as the reader sees it: the copy drawn last.

Usage: python3 scripts/read-guide-glyphs.py <guide.pdf>   (needs pdfplumber)
Prints {"<page>": {"bulletsBefore": [word, …], "doubledLines": [text, …]}, …} for the
pages that have either; pages count from 1, as pdftotext's do.
"""
import json
import sys

import pdfplumber

BULLET_FONT = "Wingdings"
# How far above the middle of its line a bullet glyph may sit, in points.
BULLET_RISE_LIMIT = 8
# How far right of a bullet its word starts, at most, in points: further out is the next
# column of a two-column page.
BULLET_WORD_GAP = 30
# A line drawn twice: how many opening characters the two copies share, and how far
# apart (in points) the copies may start.
SAME_OPENING = 8
MAX_COPY_GAP = 12
# The page header and footer are often drawn over an older layer too ("Semaine 9" over
# "Semaine 10"); the converter already reads those, so only the body is looked at.
HEADER_BAND = 70
FOOTER_BAND = 50


def font_of(char):
    return char["fontname"].split("+")[-1]


def rows_of(chars):
    """Group characters into printed lines by their top edge."""
    rows = []
    for char in sorted(chars, key=lambda c: (c["top"], c["x0"])):
        if rows and abs(char["top"] - rows[-1][0]["top"]) < 1.5:
            rows[-1].append(char)
        else:
            rows.append([char])
    return [sorted(row, key=lambda c: c["x0"]) for row in rows]


def middle(char):
    return (char["top"] + char["bottom"]) / 2


def word_after(bullet, chars):
    """The first word printed after a bullet on its line. The bullet glyph sits higher than
    the text beside it, by a different amount in each guide, so its line is the one, among
    those printed just to its right, nearest to it in height."""
    beside = [c for c in chars if bullet["x0"] < c["x0"] < bullet["x1"] + BULLET_WORD_GAP
              and not font_of(c).startswith(BULLET_FONT) and abs(middle(c) - middle(bullet)) < BULLET_RISE_LIMIT]
    printed = [c for c in beside if not c["text"].isspace()]
    if not printed:
        return ""
    nearest = min(printed, key=lambda c: abs(middle(c) - middle(bullet)))
    line = sorted((c for c in chars if c["x0"] > bullet["x0"] and not font_of(c).startswith(BULLET_FONT)
                   and abs(middle(c) - middle(nearest)) < 1), key=lambda c: c["x0"])
    word = ""
    for char in line:
        if char["text"].isspace():
            if word:
                break
            continue
        word += char["text"]
    return word


def hidden_copy(row, drawing_order):
    """The characters of an older wording drawn underneath a line, or None.

    In drawing order, such a line's characters start over: a second run opens with the
    same words at almost the same spot. The run drawn last is the one a reader sees.
    """
    drawn = sorted(row, key=drawing_order)
    texts = [c["text"] for c in drawn]
    opening = texts[:SAME_OPENING]
    for start in range(SAME_OPENING, len(drawn) - SAME_OPENING + 1):
        restarts = texts[start:start + SAME_OPENING] == opening and sum(t.isalpha() for t in opening) >= SAME_OPENING - 2
        if restarts and abs(drawn[start]["x0"] - drawn[0]["x0"]) <= MAX_COPY_GAP:
            return drawn[:start]
    return None


def quirks_of(page):
    found = {}
    rows = rows_of(page.chars)
    # A bullet left outside the page (Seereer tome 1 p.66) is not printed, and the text
    # layout does not hold it either.
    bullets = [word_after(c, page.chars) for row in rows for c in row
               if c["text"] == "y" and font_of(c).startswith(BULLET_FONT) and 0 <= c["x0"] < page.width]
    if bullets:
        found["bulletsBefore"] = bullets
    doubled = []
    position = {id(c): index for index, c in enumerate(page.chars)}
    body = [row for row in rows
            if min(c["top"] for c in row) > HEADER_BAND and max(c["bottom"] for c in row) < page.height - FOOTER_BAND]
    for row in body:
        hidden = hidden_copy(row, lambda c: position[id(c)])
        if hidden is None:
            continue
        hidden_ids = {id(c) for c in hidden}
        top = min(c["top"] for c in row) - 1
        bottom = max(c["bottom"] for c in row) + 1
        # The visible copy, with any character drawn twice at the same spot ("30 min") kept once.
        visible = page.filter(lambda obj: id(obj) not in hidden_ids).crop((0, top, page.width, bottom)).dedupe_chars()
        doubled.append(" ".join(visible.extract_text().split()))
    if doubled:
        found["doubledLines"] = doubled
    return found


with pdfplumber.open(sys.argv[1]) as pdf:
    result = {}
    for number, page in enumerate(pdf.pages, start=1):
        quirks = quirks_of(page)
        if quirks:
            result[number] = quirks
    json.dump(result, sys.stdout, ensure_ascii=False)
