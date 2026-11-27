"""
parsers/excel_parser.py
------------------------
Render every worksheet of an Excel file (.xlsx / .xls) as labelled record lines.

    [Excel Evidence: file.xlsx]

    [Sheet: Purchase Orders]
    Columns: PO Number | Date | …
    Total rows: N
    [Row 1] PO Number: PO-2026-0341 | Date: 2026-03-05 | …
"""

from __future__ import annotations

import io

from app.parsers import render_table, split_table


def parse(file_bytes: bytes, filename: str = "data.xlsx") -> str:
    import pandas as pd

    engine = "openpyxl" if filename.lower().endswith((".xlsx", ".xlsm")) else "xlrd"
    header = f"[Excel Evidence: {filename}]"
    try:
        # header=None: the real header row is found by split_table (sheets often start with titles)
        sheets = pd.read_excel(io.BytesIO(file_bytes), sheet_name=None, engine=engine, dtype=str, header=None)
    except Exception as exc:
        raise ValueError(f"not a readable Excel workbook ({' '.join(str(exc).split())[:120]})") from exc

    lines = [header]
    for sheet_name, frame in sheets.items():
        frame = frame.dropna(how="all").dropna(axis=1, how="all")
        lines += ["", f"[Sheet: {sheet_name}]"]
        preamble, columns, rows = split_table(frame.values.tolist()) if not frame.empty else ([], [], [])
        if not columns:
            lines.append("(Empty sheet)")
            continue
        lines += preamble + render_table(columns, rows)
    return "\n".join(lines).strip()
