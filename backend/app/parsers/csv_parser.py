"""
parsers/csv_parser.py
----------------------
Render CSV evidence as labelled record lines (Python stdlib csv).

    [CSV Evidence: file.csv]
    Account Number: 0418… | Branch: …        ← lines before the real header, kept as metadata
    Columns: A | B
    Total rows: N
    [Row 1] A: value | B: value

The delimiter (comma, semicolon, tab or pipe) is detected from the file, and
title / account-information lines above the column header are recognised
(app.parsers.split_table) instead of being mistaken for the header.
"""

import csv
import io

from app.parsers import decode_text, render_table, split_table

_DELIMITERS = ",;\t|"


def _delimiter(text: str) -> str:
    """The delimiter that splits the most sample lines into the same number (>1) of fields.
    Title lines above the table (one field for every delimiter) do not affect the choice."""
    sample = [line for line in text.splitlines()[:200] if line.strip()]
    best, best_score = ",", 0
    for delimiter in _DELIMITERS:
        widths = [len(row) for row in csv.reader(sample, delimiter=delimiter) if len(row) > 1]
        if not widths:
            continue
        typical = max(set(widths), key=widths.count)
        score = widths.count(typical) * (typical - 1)
        if score > best_score:
            best, best_score = delimiter, score
    return best


def parse(file_bytes: bytes, filename: str = "data.csv") -> str:
    text = decode_text(file_bytes)
    rows = list(csv.reader(io.StringIO(text), delimiter=_delimiter(text)))
    preamble, header, data = split_table(rows)
    if not header:
        return ""                                     # reported as an empty file by the collector
    return "\n".join([f"[CSV Evidence: {filename}]", *preamble, *render_table(header, data)])
