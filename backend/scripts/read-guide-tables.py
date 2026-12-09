"""Print the drawn tables of some pages of a PDF as JSON: one entry per page, each table a list of rows of cell text.

The teacher's guide lays a routine's steps out as a ruled table (step | teacher's
role | pupils' role) whose step names wrap over several lines; the plain-text
layout interleaves those lines with the other columns, so only the ruling lines
say where one step ends. convert-reading-guide.mjs calls this to read them.

Usage: python3 scripts/read-guide-tables.py <guide.pdf> <page> [<page> …]   (needs pdfplumber)
Pages count from 1, as pdftotext's do. Prints {"<page>": [table, …], …}.
"""
import json
import sys

import pdfplumber


def cell_text(cell):
    return (cell or "").strip()


def encloses(outer, inner):
    return outer is not inner and outer.bbox[0] <= inner.bbox[0] and outer.bbox[1] <= inner.bbox[1] \
        and outer.bbox[2] >= inner.bbox[2] and outer.bbox[3] >= inner.bbox[3]


def restore_bullets(page):
    # Some bullets are the letter "y" drawn in Wingdings (see read-guide-glyphs.py); the
    # cells should read a bullet, not a "y".
    for char in page.chars:
        if char["text"] == "y" and char["fontname"].split("+")[-1].startswith("Wingdings"):
            char["text"] = "•"


def tables_of(page):
    restore_bullets(page)
    # The Balant guide draws a page-sized frame that pdfplumber reads as one more table,
    # holding every real table's text in its cells; a "table" around other tables is skipped.
    found = page.find_tables()
    tables = [table for table in found if not any(encloses(table, other) for other in found)]
    return [[[cell_text(cell) for cell in row] for row in table.extract()] for table in tables]


with pdfplumber.open(sys.argv[1]) as pdf:
    pages = [int(number) for number in sys.argv[2:]]
    json.dump({number: tables_of(pdf.pages[number - 1]) for number in pages}, sys.stdout, ensure_ascii=False)
