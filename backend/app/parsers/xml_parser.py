"""
parsers/xml_parser.py
----------------------
Extract structured text from XML evidence files (.xml) using lxml / ElementTree.

Two kinds of content are recognised:

  • Repeating items — sibling elements with the same tag that each carry several
    values (transactions in a payment file, rows of an export, log entries) — are
    rendered one record per line in the shared format, so the rule engine reads
    them like spreadsheet rows:

        [Record 3] InstrId: TXN-2526-0412 | InstdAmt: 97910.40 | InstdAmt Ccy: INR | Cdtr Nm: …

  • Everything else (headers, metadata, one-off elements) is kept as readable
    label paths:

        Document > CstmrCdtTrfInitn > GrpHdr > MsgId: TMH-NEFT-20260213-W01

Namespaces are stripped; attributes become "<tag> <attribute>" fields. Malformed
XML is reported as a parse warning and the raw text is kept, so nothing is lost.
"""

from __future__ import annotations

from collections import Counter

from app.parsers import decode_text, format_record, parse_warning

_MAX_RECORDS = 5000
_MIN_FIELDS = 2          # a repeated element needs at least this many values to count as a record


def _tag(element) -> str:
    tag = element.tag if isinstance(element.tag, str) else ""
    return tag.split("}", 1)[1] if "}" in tag else tag


def _children(element) -> list:
    return [child for child in element if isinstance(child.tag, str)]       # skip comments / PIs


def _leaves(element, prefix: tuple[str, ...] = ()) -> list[tuple[tuple[str, ...], str]]:
    """(relative tag path, value) for every text value and attribute below `element`."""
    out = [((*prefix, k.split("}", 1)[-1]), v.strip()) for k, v in element.attrib.items() if v.strip()]
    children = _children(element)
    text = (element.text or "").strip()
    if text and (not children or prefix):
        out.append((prefix or (_tag(element),), text))
    for child in children:
        out += _leaves(child, (*prefix, _tag(child)))
    return out


def _record_groups(root) -> list[list]:
    """Groups of sibling elements that repeat and carry values — outermost groups only."""
    groups, claimed = [], set()

    def walk(element) -> None:
        children = _children(element)
        counts = Counter(_tag(child) for child in children)
        for tag, count in counts.items():
            if count < 2:
                continue
            items = [c for c in children if _tag(c) == tag]
            if sum(len(_leaves(c)) >= _MIN_FIELDS for c in items) >= max(2, len(items) // 2):
                groups.append(items)
                claimed.update(id(c) for c in items)
        for child in children:
            if id(child) not in claimed:
                walk(child)
    walk(root)
    return groups


def _identified_elements(root) -> list:
    """When nothing repeats (a file with a single transaction), the innermost elements that carry their own
    document identifier among several values are still records: <CdtTrfTxInf> with InstrId TXN-…"""
    from app.services.values import find_ids

    def qualifies(element) -> bool:
        leaves = _leaves(element)
        return element is not root and len(leaves) >= 3 and any(
            find_ids(value) == [value] and path[-1].lower().endswith(("id", "number", "no", "ref"))
            for path, value in leaves)

    found = []

    def walk(element) -> bool:
        inner = [walk(child) for child in _children(element)]
        if any(inner):
            return True
        if qualifies(element):
            found.append(element)
            return True
        return False
    walk(root)
    return found


def _fields(element) -> list[tuple[str, str]]:
    """Name each value by the shortest tail of its path that is unique within the record."""
    leaves = _leaves(element)
    paths = [path for path, _ in leaves]
    totals, seen = Counter(paths), Counter()
    fields = []
    for path, value in leaves:
        for size in range(1, len(path) + 1):
            tail = path[-size:]
            if sum(p[-size:] == tail for p in paths) == totals[path] or size == len(path):
                break
        seen[path] += 1
        key = " ".join(tail) + (f" {seen[path]}" if totals[path] > 1 else "")   # repeated sub-items: "sku 1", "sku 2"
        fields.append((key, value))
    return fields


def _path_lines(element, path: str, skip: set[int]) -> list[str]:
    if id(element) in skip:
        return []
    tag = _tag(element)
    current = f"{path} > {tag}" if path else tag
    lines = []
    text = (element.text or "").strip()
    if text:
        lines.append(f"{current}: {text}")
    for key, value in element.attrib.items():
        if value.strip():
            lines.append(f"{current} @{key.split('}', 1)[-1]}: {value.strip()}")
    for child in _children(element):
        lines.extend(_path_lines(child, current, skip))
    tail = (element.tail or "").strip()
    if tail and path:
        lines.append(f"{path}: {tail}")
    return lines


def _parse_root(file_bytes: bytes):
    try:
        from lxml import etree

        parser = etree.XMLParser(resolve_entities=False, no_network=True, recover=False, huge_tree=True)
        return etree.fromstring(file_bytes, parser=parser)
    except ImportError:
        import xml.etree.ElementTree as ET

        return ET.fromstring(file_bytes)


def parse(file_bytes: bytes, filename: str = "data.xml") -> str:
    header = f"[XML Evidence: {filename}]"
    try:
        root = _parse_root(file_bytes)
    except Exception as exc:          # malformed XML: keep the raw text so nothing is lost
        text = decode_text(file_bytes)
        warning = parse_warning(f"not well-formed XML ({' '.join(str(exc).split())[:120]}); read as plain text")
        return f"{header}\n{warning}\n\n{text}" if text.strip() else ""

    groups = _record_groups(root) or [[item] for item in _identified_elements(root)]
    in_records = {id(item) for group in groups for item in group}
    lines = [header, ""] + _path_lines(root, "", in_records)

    number = 0
    for group in groups:
        lines += ["", f"[Sheet: {_tag(group[0])}]", f"Total records: {len(group)}", ""]
        for item in group:
            number += 1
            if number > _MAX_RECORDS:
                lines.append(parse_warning(f"only the first {_MAX_RECORDS} records were read"))
                break
            lines.append(format_record("Record", number, _fields(item)))
    if len(lines) <= 2:
        return f"{header}\n(No text content found)"
    return "\n".join(lines).strip()
