"""
app/parsers
-----------
Evidence parsers. `parse_evidence()` is the single dispatch used by the Evidence
Collector; `parse_bytes()` is reused by the ZIP extractor for archive members.

Every parser returns plain text. Structured sources (CSV, Excel, JSON, email)
render one record per line in the shared format read by app.services.records:

    [Row 3] Field: value | Field: value

Parsers are imported lazily so a dependency only loads when a file of that type
is actually processed. Documents go through parsers/document_parser.py (light by
default, Docling optional); images and scanned pages through the vision model.
"""

from __future__ import annotations

import asyncio
import importlib
import re
from collections.abc import Iterable
from contextvars import ContextVar
from pathlib import Path

from app.utils.file_detector import detect_file_type

_MIDNIGHT = re.compile(r"^(\d{4}-\d{2}-\d{2})[ T]00:00:00$")

_DOCUMENT_FORMATS = {
    "pdf": "pdf",
    "docx": "docx",
    "doc": "docx",
    "pptx": "pptx",
    "html": "html",
    "markdown": "md",
}

_MODULE_PARSERS = {
    "image": "image_parser",
    "email": "email_parser",
    "msg": "msg_parser",
    "csv": "csv_parser",
    "excel": "excel_parser",
    "xml": "xml_parser",
    "json": "json_parser",
    "zip": "zip_extractor",
}


# Problems a parser hit but worked around (invalid JSON read as text, records capped, archive
# members skipped …). Written into the text as one line each; the collector reports them.
PARSE_WARNING = re.compile(r"^\[Parse warning: (?P<text>.+)\]$", re.MULTILINE)


def parse_warning(text: str) -> str:
    return f"[Parse warning: {text}]"


def decode_text(file_bytes: bytes) -> str:
    """Decode text bytes as UTF-8 (with or without BOM), falling back to Latin-1."""
    try:
        return file_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        return file_bytes.decode("latin-1", errors="replace")


def clean_cell(value: object) -> str:
    """Normalise one field value for a record line (single line, no '|', no fake midnight)."""
    text = " ".join(str(value if value is not None else "").split())
    if text.lower() in {"nan", "none", "nat", "null"}:
        return ""
    return _MIDNIGHT.sub(r"\1", text).replace("|", "/")


def format_record(label: str, index: int, fields: Iterable[tuple[str, object]]) -> str:
    """Render one record in the shared line format: [Label N] Key: value | Key: value."""
    pairs = [(key, clean_cell(value)) for key, value in fields]
    return f"[{label} {index}] " + " | ".join(f"{key}: {value}" for key, value in pairs if value)


_NUMERIC_CELL = re.compile(r"^[-+(]?[₹$€£]?\s?[\d,.:/\- ]+\)?%?$")


def _filled(row: list[object]) -> int:
    return sum(1 for cell in row if clean_cell(cell))


def _label_like(row: list[object]) -> bool:
    cells = [clean_cell(c) for c in row if clean_cell(c)]
    return bool(cells) and sum(not _NUMERIC_CELL.match(c) for c in cells) >= 0.6 * len(cells)


def split_table(rows: list[list[object]]) -> tuple[list[str], list[str], list[list[object]]]:
    """Find the real header row of an exported table.

    Bank statements, ERP and telecom exports often start with title or "Account: …" lines before
    the column header. The header is the first of the leading rows that is about as wide as the
    data rows and made of labels rather than numbers. Returns (preamble lines, header, data rows).
    """
    rows = [list(r) for r in rows if _filled(r)]
    if not rows:
        return [], [], []
    widths = [_filled(r) for r in rows]
    typical = max(set(widths), key=widths.count)
    start = 0
    for i, row in enumerate(rows[:30]):
        if widths[i] >= max(2, round(0.6 * typical)) and _label_like(row) and i + 1 < len(rows) \
                and widths[i + 1] >= max(1, round(0.5 * typical)):
            start = i
            break
    preamble = [" | ".join(clean_cell(c) for c in row if clean_cell(c)) for row in rows[:start]]
    header = [clean_cell(cell) or f"Column {i + 1}" for i, cell in enumerate(rows[start])]
    return preamble, header, rows[start + 1:]


def render_table(header: list[str], rows: list[list[object]]) -> list[str]:
    """Render a header + data rows as Columns / Total rows / [Row N] lines."""
    lines = [f"Columns: {' | '.join(header)}", f"Total rows: {len(rows)}", ""]
    for number, row in enumerate(rows, start=1):
        line = format_record("Row", number, zip(header, row))
        if line.rstrip() != f"[Row {number}]":
            lines.append(line)
    return lines


def parse_bytes(file_bytes: bytes, filename: str, file_type: str | None = None) -> str:
    """Parse in-memory evidence. Audio/video need a file on disk — see parse_evidence()."""
    file_type = file_type or detect_file_type(filename)
    if file_type in _DOCUMENT_FORMATS:
        from app.parsers.document_parser import parse_document

        return parse_document(file_bytes, filename, _DOCUMENT_FORMATS[file_type])
    if file_type in _MODULE_PARSERS:
        module = importlib.import_module(f"app.parsers.{_MODULE_PARSERS[file_type]}")
        return module.parse(file_bytes, filename)
    if file_type == "txt":
        return decode_text(file_bytes)
    return ""


_MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024
_MAX_ATTACHMENTS = 25
_UNPARSED_ATTACHMENT_TYPES = {"audio", "video", "unknown"}


_ATTACHMENT_DEPTH: ContextVar[int] = ContextVar("attachment_depth", default=0)


def render_attachments(attachments: list[tuple[str, bytes]]) -> list[str]:
    """Parse the readable attachments of an email (or similar container) into text sections.

    Each attachment becomes "[Attachment: name]" followed by its parsed text, so records inside
    attached spreadsheets / statements are extracted like any other evidence. Problems become
    parse warnings — an unreadable attachment never fails the message itself. Emails attached to
    emails are followed two levels deep.
    """
    depth = _ATTACHMENT_DEPTH.get()
    lines: list[str] = []
    for index, (name, data) in enumerate(attachments):
        if index >= _MAX_ATTACHMENTS:
            lines.append(parse_warning(f"only the first {_MAX_ATTACHMENTS} attachments were read"))
            break
        file_type = detect_file_type(name)
        if file_type in _UNPARSED_ATTACHMENT_TYPES or not data:
            continue
        if len(data) > _MAX_ATTACHMENT_BYTES:
            lines.append(parse_warning(f"attachment {name} was not read (larger than "
                                       f"{_MAX_ATTACHMENT_BYTES // (1024 * 1024)} MB)"))
            continue
        if depth >= 2 and file_type in {"email", "msg", "zip"}:
            lines.append(parse_warning(f"nested attachment {name} skipped (maximum depth reached)"))
            continue
        token = _ATTACHMENT_DEPTH.set(depth + 1)
        try:
            text = parse_bytes(data, name, file_type)
        except Exception as exc:
            lines.append(parse_warning(f"attachment {name} could not be read ({' '.join(str(exc).split())[:120]})"))
            continue
        finally:
            _ATTACHMENT_DEPTH.reset(token)
        if text.strip():
            lines += ["", f"[Attachment: {name}]", text.strip()]
    return lines


async def parse_evidence(file_bytes: bytes, filename: str) -> str:
    """Parse an evidence file's bytes (from services/storage.py) into text; blocking parsers run in a thread."""
    file_type = detect_file_type(filename)
    if file_type in {"audio", "video"}:
        return await _transcribe(file_bytes, filename, file_type)
    return await asyncio.to_thread(parse_bytes, file_bytes, filename, file_type)


async def _transcribe(file_bytes: bytes, filename: str, file_type: str) -> str:
    """Whisper transcript with a header line. Failures propagate so the file is reported as failed."""
    from app.services.llm_service import transcribe_audio

    return f"[{file_type.title()} Transcript: {filename}]\n\n{await transcribe_audio(file_bytes, filename)}"
