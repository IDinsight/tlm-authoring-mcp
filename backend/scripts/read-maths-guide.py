"""Print some pages of a CI maths teacher's guide as JSON, with every piece of text tagged by its colour.

The maths guide is bilingual line by line: each statement is printed twice, first in the
pupils' first language (in colour: Wolof green, Pulaar red, Seereer orange; white on a
coloured table header) and then in French (in black). The plain-text layout loses that
colour, and with it the only reliable way to tell the two apart, so convert-maths-guide.mjs
reads the pages through this script instead. Which colour is the first language is the
converter's call: it differs by edition, and headings are printed in a colour of their own.

Usage: python3 scripts/read-maths-guide.py <guide.pdf> <first page> <last page>   (needs pdfplumber)
Pages count from 1, as pdftotext's do. Prints {"<page>": {"tables": [...], "lines": [...]}, ...}:
  - a table is {"top", "bottom", "rows"}; a row is a list of cells, null where a merged cell
    from the row above continues; a cell is {"x0", "x1", "top", "bottom", "lines"}, its lines
    in reading order, each {"colour", "bold", "text", "xs"} (`xs`: where each word starts) (a model lesson alternates
    the two languages paragraph by paragraph inside one cell, so the order is kept);
  - a line is the text printed outside every table: {"top", "x0", "colour", "bold", "text"}.
A colour is "black", "white" or "#rrggbb".
"""
import json
import sys

import pdfplumber
from pdfplumber.utils import extract_words

# The Pulaar edition sets its words close together: at pdfplumber's default gap (3 pt)
# "les nombres de 0 à 5" reads "les nombresde0à5".
WORD_GAP = 1.5


def colour_of(word):
    """The word's fill colour: "black", "white", or "#rrggbb". Which colour is the first
    language is the converter's call (it differs by edition); headings use yet another."""
    colour = word.get("non_stroking_color")
    if colour is None:
        return "black"
    values = colour if isinstance(colour, (list, tuple)) else [colour]
    if not all(isinstance(v, (int, float)) for v in values):
        return "black"  # a pattern fill pdfplumber cannot read: none of the guide's text colours
    if len(values) == 1:
        values = values * 3
    elif len(values) == 4:  # CMYK
        c, m, y, k = values
        values = [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
    rgb = tuple(round(v * 255) for v in values)
    if max(rgb) < 30:
        return "black"
    if min(rgb) > 235:
        return "white"
    return "#%02x%02x%02x" % rgb


def is_bold(word):
    return "bold" in word["fontname"].lower()


def lines_of(words, tolerance=3):
    """Group words into printed lines, top to bottom, each line's words left to right."""
    lines = []
    for word in sorted(words, key=lambda w: (round(w["top"]), w["x0"])):
        if lines and abs(lines[-1]["top"] - word["top"]) <= tolerance:
            lines[-1]["words"].append(word)
        else:
            lines.append({"top": word["top"], "words": [word]})
    for line in lines:
        line["words"].sort(key=lambda w: w["x0"])
    return lines


def runs_by_colour(line_words):
    """One printed line can hold both languages side by side; split it where the colour changes."""
    runs = []
    for word in line_words:
        colour = colour_of(word)
        if runs and runs[-1]["colour"] == colour:
            runs[-1]["words"].append(word)
        else:
            runs.append({"colour": colour, "words": [word]})
    return runs


def cell_of(page_words, bbox):
    # A word belongs to the one cell its middle falls in. Cropping the page to the cell
    # instead would hand a word that touches a rule to both cells it straddles.
    words = [w for w in page_words if inside_any(w, [bbox])]
    cell = {"x0": round(bbox[0]), "x1": round(bbox[2]), "top": round(bbox[1]), "bottom": round(bbox[3]), "lines": []}
    for line in lines_of(words):
        for run in runs_by_colour(line["words"]):
            cell["lines"].append(line_record(run))
    return cell


def line_record(run):
    # `xs` is where each word of `text` starts: some tables draw no rule between their
    # columns below the header, so the converter sorts words into columns by position.
    return {
        "colour": run["colour"],
        "bold": all(is_bold(w) for w in run["words"]),
        "text": " ".join(w["text"] for w in run["words"]),
        "xs": [round(w["x0"]) for w in run["words"]],
    }


def encloses(outer, inner):
    return outer is not inner and outer.bbox[0] <= inner.bbox[0] + 1 and outer.bbox[1] <= inner.bbox[1] + 1 \
        and outer.bbox[2] >= inner.bbox[2] - 1 and outer.bbox[3] >= inner.bbox[3] - 1


def inside_any(word, boxes):
    middle_x = (word["x0"] + word["x1"]) / 2
    middle_y = (word["top"] + word["bottom"]) / 2
    return any(b[0] <= middle_x <= b[2] and b[1] <= middle_y <= b[3] for b in boxes)


def with_true_widths(chars):
    """Take the slant out of slanted letters' boxes.

    One edition sets its italics by slanting upright letters, and a slanted letter's box
    reaches over the next letter by the slant (about 4 pt here). The space between two words
    then shows as a smaller overlap, never a gap: "les nombres de 0 à 5" reads
    "les nombresde0à5". The slant is the text matrix's shear times the letter's height.
    """
    return [dict(c, x1=c["x1"] - slant_of(c)) if slant_of(c) else c for c in chars]


def slant_of(char):
    _, _, shear, scale, _, _ = char["matrix"]
    return abs(shear / scale) * (char["bottom"] - char["top"]) if scale else 0


def read_page(page):
    found = page.find_tables()
    # A header cell is sometimes also reported as a little table of its own; keep the outer one.
    tables = [t for t in found if not any(encloses(other, t) for other in found)]
    result = {"tables": [], "lines": []}
    page_words = extract_words(with_true_widths(page.chars), x_tolerance=WORD_GAP, extra_attrs=["non_stroking_color", "fontname"])
    for table in tables:
        rows = [[cell_of(page_words, c) if c else None for c in row.cells] for row in table.rows]
        result["tables"].append({"top": round(table.bbox[1]), "bottom": round(table.bbox[3]), "rows": rows})
    boxes = [t.bbox for t in tables]
    words = [w for w in page_words if not inside_any(w, boxes)]
    for line in lines_of(words):
        for run in runs_by_colour(line["words"]):
            result["lines"].append({"top": round(line["top"]), "x0": round(run["words"][0]["x0"]), **line_record(run)})
    return result


def main():
    pdf_path, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    with pdfplumber.open(pdf_path) as pdf:
        pages = {str(n): read_page(pdf.pages[n - 1]) for n in range(first, min(last, len(pdf.pages)) + 1)}
    json.dump(pages, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
