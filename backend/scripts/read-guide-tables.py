"""Print the drawn tables of some pages of a PDF as JSON: one entry per page, each table a list of rows of cell text.

The teacher's guide lays a routine's steps out as a ruled table (step | teacher's
role | pupils' role) whose step names wrap over several lines; the plain-text
layout interleaves those lines with the other columns, so only the ruling lines
say where one step ends. convert-ci-guide.mjs calls this to read them.

Usage: python3 scripts/read-guide-tables.py <guide.pdf> <page> [<page> …]   (needs pdfplumber)
Pages count from 1, as pdftotext's do. Prints {"<page>": [table, …], …}.
"""
import json
import sys

import pdfplumber


def cell_text(cell):
    return (cell or "").strip()


def tables_of(page):
    return [[[cell_text(cell) for cell in row] for row in table.extract()] for table in page.find_tables()]


with pdfplumber.open(sys.argv[1]) as pdf:
    pages = [int(number) for number in sys.argv[2:]]
    json.dump({number: tables_of(pdf.pages[number - 1]) for number in pages}, sys.stdout, ensure_ascii=False)
