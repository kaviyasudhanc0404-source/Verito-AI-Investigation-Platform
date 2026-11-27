"""
parsers/document_parser.py
---------------------------
Lightweight document parser for PDF, Word, PowerPoint, HTML and Markdown.

It writes the same shape of text the rest of the pipeline was built around:

    [Document: name.pdf]

    [Page 1]

    ## heading            (where the format has real headings)
    free text …
    | Col | Col |         Markdown tables → read as structured records
    |---|---|
    | v | v |

Libraries: pdfplumber (text + tables), pypdfium2 (page rendering), python-docx,
python-pptx and lxml — tens of MB of memory instead of the several GB a layout
model needs, so it runs on a 0.1 CPU / 500 MiB cloud server. Scanned PDF pages and
meaningful embedded images are read by the vision model (services/ocr_service.py,
services/caption_service.py), within per-file limits that protect the free quota.

DOCUMENT_PARSER=docling switches back to Docling where it is installed.
"""

from __future__ import annotations

import bisect
import io
import logging
import re

from app.core.config import get_settings

logger = logging.getLogger(__name__)

_HEADING_STYLE = re.compile(r"heading\s*(\d)", re.IGNORECASE)
_MIN_PAGE_CHARS = 25          # a PDF page with less text than this is treated as scanned


def parse_document(file_bytes: bytes, filename: str, fmt: str) -> str:
    """Parse a document into structured text ("" when it has no content). Raises on unreadable files."""
    settings = get_settings()
    if settings.document_parser.lower() == "docling":
        try:
            from app.parsers.docling_parser import parse_with_docling

            return parse_with_docling(file_bytes, filename, fmt=fmt)        # type: ignore[arg-type]
        except ImportError:
            logger.warning("DOCUMENT_PARSER=docling but Docling is not installed; using the light parser")
    parsers = {"pdf": _pdf, "docx": _docx, "pptx": _pptx, "html": _html, "md": _markdown}
    if fmt not in parsers:
        raise ValueError(f"unsupported document format '{fmt}'")
    body = parsers[fmt](file_bytes, filename).strip()
    if fmt in {"pdf", "docx", "pptx"}:
        body = _with_images(body, file_bytes, filename, fmt)
    body = re.sub(r"\n{3,}", "\n\n", body).strip()
    return f"[Document: {filename}]\n\n{body}" if body else ""


# ── Shared helpers ────────────────────────────────────────────────────────────

def _cell(value: object) -> str:
    return " ".join(str(value if value is not None else "").split()).replace("|", "/")


def markdown_table(rows: list[list[object]]) -> list[str]:
    """Rows → Markdown table lines (first row = header). One-column tables become plain lines."""
    cleaned = [[_cell(c) for c in row] for row in rows]
    cleaned = [row for row in cleaned if any(row)]
    if not cleaned:
        return []
    width = max(len(row) for row in cleaned)
    if width == 1:
        return [row[0] for row in cleaned]
    cleaned = [row + [""] * (width - len(row)) for row in cleaned]
    lines = ["| " + " | ".join(cleaned[0]) + " |", "|" + "|".join(["---"] * width) + "|"]
    lines += ["| " + " | ".join(row) + " |" for row in cleaned[1:]]
    return ["", *lines, ""]


def _join(lines: list[str]) -> str:
    return "\n".join(line.rstrip() for line in lines)


# ── PDF ───────────────────────────────────────────────────────────────────────

def _pdf(data: bytes, filename: str) -> str:
    import pdfplumber

    settings = get_settings()
    vision_pages = settings.max_vision_pages
    pages: list[str] = []
    skipped_scans = 0
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        total = len(pdf.pages)
        for number, page in enumerate(pdf.pages, start=1):
            text = _pdf_page(page)
            if len(text.replace("|", "").strip()) < _MIN_PAGE_CHARS:
                if vision_pages > 0:
                    vision_pages -= 1
                    ocr = _ocr_pdf_page(data, number - 1, filename)
                    text = f"[Image OCR Text]\n{ocr}" if ocr else text
                else:
                    skipped_scans += 1
            if text.strip():
                pages.append(f"[Page {number}]\n\n{text.strip()}" if total > 1 else text.strip())
    if skipped_scans:
        from app.parsers import parse_warning

        pages.append(parse_warning(f"{skipped_scans} scanned page(s) were not read (limit of "
                                   f"{settings.max_vision_pages} per file)"))
    return "\n\n".join(pages)


def _find_tables(page) -> list[tuple[tuple, list[list[str]]]]:
    """(bbox, rows) of every table on the page, top to bottom.

    Ruled tables come from pdfplumber. Tables drawn with horizontal rules only (bank statements,
    ERP exports) are rebuilt here: rows from the rules, columns from the vertical gaps that the data
    rows leave empty, and the column header from the text band just above the first rule."""
    words = _stream_words(page.chars)
    ruled = page.find_tables()
    if ruled:
        return sorted(((t.bbox, _table_rows(t, words)) for t in ruled), key=lambda item: item[0][1])
    rules = sorted({round(e["top"], 1) for e in page.edges if e.get("orientation") == "h"})
    if len(rules) < 3:
        return []
    try:
        candidates = page.find_tables({"vertical_strategy": "text", "horizontal_strategy": "lines"})
    except Exception:
        return []
    tables = []
    for candidate in candidates:
        built = _rule_table(candidate.bbox, rules, words)
        if built:
            tables.append(built)
    return sorted(tables, key=lambda item: item[0][1])


def _rule_table(bbox: tuple, rules: list[float], words: list[dict]) -> tuple[tuple, list[list[str]]] | None:
    x0, top, x1, bottom = bbox
    lines = [y for y in rules if top - 1 <= y <= bottom + 1]
    lines = [y for i, y in enumerate(lines) if i == 0 or y - lines[i - 1] > 2]
    if len(lines) < 3:
        return None
    centre = lambda w: (w["top"] + w["bottom"]) / 2            # noqa: E731
    data = [w for w in words if x0 - 1 <= w["x0"] < x1 and lines[0] <= centre(w) <= lines[-1]]
    edges = _column_edges(data, (x0, top, x1, bottom))
    if len(edges) < 4:                                          # fewer than 3 columns: not a real table
        return None
    # the column header: up to three text lines directly above the first rule
    above = sorted((w for w in words if x0 - 1 <= w["x0"] < x1 and lines[0] - 36 <= centre(w) < lines[0]),
                   key=lambda w: -w["bottom"])
    band, last = [], lines[0]
    for w in above:
        if last - w["bottom"] > 14:
            break
        band.append(w)
        last = min(last, w["top"])
    bands = ([(min(w["top"] for w in band) - 1, lines[0])] if band else []) + list(zip(lines, lines[1:]))
    rows = []
    for number, (y0, y1) in enumerate(bands):
        inside = [w for w in words if x0 - 1 <= w["x0"] < x1 and y0 <= centre(w) < y1]
        columns: list[list[dict]] = [[] for _ in edges[1:]]
        header = (number == 0 and bool(band)) or (bool(inside) and not any(c.isdigit() for w in inside for c in w["text"]))
        for w in inside:                                    # each word in exactly one column
            # data words go by their first letter (overflowing IDs stay in their column); header labels
            # by their middle, because they are often left-aligned over right-aligned amount columns
            x = (w["x0"] + w["x1"]) / 2 if header else w["x0"] + 0.5
            index = min(max(bisect.bisect_right(edges, x) - 1, 0), len(columns) - 1)
            columns[index].append(w)
        cells = [" ".join(w["text"] for w in sorted(col, key=lambda w: (round(w["top"]), w["x0"])))
                 for col in columns]
        if any(cells):
            rows.append(cells)
    if len(rows) < 3:
        return None
    return (x0, bands[0][0], x1, lines[-1]), rows


def _stream_words(chars: list[dict]) -> list[dict]:
    """Words in the order the PDF draws them. Text that overflows a narrow column and overlaps its
    neighbour is drawn as a separate string, so it stays a separate word here (a purely positional
    grouping would interleave the two into nonsense such as "BalancPehysical")."""
    words: list[dict] = []
    current: dict | None = None
    for char in chars:
        text = char.get("text", "")
        size = float(char.get("size") or 8)
        if current is not None and text.strip() and abs(char["top"] - current["top"]) <= 2 \
                and -1.0 <= char["x0"] - current["x1"] <= max(1.0, 0.25 * size):
            current["text"] += text
            current["x1"] = max(current["x1"], char["x1"])
            current["bottom"] = max(current["bottom"], char["bottom"])
            continue
        if current is not None:
            words.append(current)
        current = {"text": text, "x0": char["x0"], "x1": char["x1"], "top": char["top"],
                   "bottom": char["bottom"]} if text.strip() else None
    if current is not None:
        words.append(current)
    return words


def _column_edges(words: list[dict], bbox: tuple) -> list[float]:
    """x positions between columns: valleys (≥ 3pt wide) that almost no word crosses. A few rows may
    overflow a column (long reference numbers); they are tolerated and assigned by their first letter."""
    if not words:
        return []
    left, right = bbox[0], bbox[2]
    bins = max(1, int((right - left) * 2))               # 0.5pt resolution
    cover = [0] * bins
    for w in words:
        for i in range(max(0, int((w["x0"] - left) * 2)), min(bins, int((w["x1"] - left) * 2) + 1)):
            cover[i] += 1
    rows = len({round(w["top"]) for w in words})
    allowed = max(0, int(rows * 0.06))
    first = next(i for i, c in enumerate(cover) if c)
    last = bins - 1 - next(i for i, c in enumerate(reversed(cover)) if c)
    edges, run_start = [left], None
    for i in range(first, last + 1):
        if cover[i] <= allowed:
            run_start = i if run_start is None else run_start
        elif run_start is not None:
            if i - run_start >= 6:
                edges.append(left + (run_start + i) / 4)
            run_start = None
    return edges + [right]


def _table_rows(table, words: list[dict]) -> list[list[str]]:
    """Cell text from whole words (a word belongs to the cell its first letter is in), so header text
    that overflows a narrow column is not split mid-word between two cells."""
    rows = []
    for row in table.rows:
        cells = [cell for cell in row.cells if cell is not None]
        assigned: list[list[dict]] = [[] for _ in cells]
        for w in words:                                     # each word in exactly one cell
            cx, cy = w["x0"] + 0.5, (w["top"] + w["bottom"]) / 2
            for index, (cx0, ctop, cx1, cbottom) in enumerate(cells):
                if cx0 - 1 <= cx < cx1 and ctop - 1 <= cy <= cbottom + 1:
                    assigned[index].append(w)
                    break
        rows.append([" ".join(w["text"] for w in sorted(group, key=lambda w: (round(w["top"]), w["x0"])))
                     for group in assigned])
    return rows


def _pdf_page(page) -> str:
    """Text and tables of one page, in top-to-bottom order."""
    try:
        page = page.dedupe_chars()           # "fake bold" text is drawn twice, slightly offset
    except Exception:
        pass
    tables = _find_tables(page)
    x0, top, x1, bottom = page.bbox
    boxes = [bbox for bbox, _ in tables]

    def outside_tables(obj) -> bool:
        if obj.get("object_type") != "char":
            return True
        cx, cy = (obj["x0"] + obj["x1"]) / 2, (obj["top"] + obj["bottom"]) / 2
        return not any(bx0 <= cx <= bx1 and btop <= cy <= bbottom for bx0, btop, bx1, bbottom in boxes)

    def region_text(y0: float, y1: float) -> str:
        if y1 - y0 < 1:
            return ""
        try:
            region = page.crop((x0, max(top, y0), x1, min(bottom, y1)), strict=False)
            return (region.filter(outside_tables).extract_text() or "").strip()
        except Exception:                                   # malformed geometry: skip the region
            return ""

    parts: list[str] = []
    cursor = top
    for bbox, rows in tables:
        parts.append(region_text(cursor, bbox[1]))
        parts.append(_join(markdown_table(rows)))
        cursor = max(cursor, bbox[3])
    parts.append(region_text(cursor, bottom))
    return "\n\n".join(p for p in parts if p.strip())


def _ocr_pdf_page(data: bytes, index: int, filename: str) -> str:
    try:
        import pypdfium2 as pdfium

        document = pdfium.PdfDocument(data)
        image = document[index].render(scale=2).to_pil()
        buffer = io.BytesIO()
        image.convert("RGB").save(buffer, format="JPEG", quality=85)
        from app.services.ocr_service import extract_text_from_image_bytes

        return extract_text_from_image_bytes(buffer.getvalue(), f"{filename}-page-{index + 1}.jpg").strip()
    except Exception as exc:
        logger.warning("%s: page %d could not be read with OCR: %s", filename, index + 1, exc)
        return ""


# ── Word ──────────────────────────────────────────────────────────────────────

def _docx(data: bytes, filename: str) -> str:
    from docx import Document
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    document = Document(io.BytesIO(data))
    lines: list[str] = []
    for child in document.element.body.iterchildren():
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "p":
            lines.append(_docx_paragraph(Paragraph(child, document)))
        elif tag == "tbl":
            rows = [[cell.text for cell in _unique_cells(row.cells)] for row in Table(child, document).rows]
            lines += markdown_table(rows)
    return _join(lines)


def _unique_cells(cells) -> list:
    """python-docx repeats a merged cell once per grid column; keep it once."""
    seen, unique = set(), []
    for cell in cells:
        if id(cell._tc) not in seen:
            seen.add(id(cell._tc))
            unique.append(cell)
    return unique


def _docx_paragraph(paragraph) -> str:
    text = " ".join(paragraph.text.split())
    if not text:
        return ""
    style = (paragraph.style.name if paragraph.style is not None else "") or ""
    heading = _HEADING_STYLE.search(style)
    if heading:
        return f"{'#' * min(int(heading.group(1)) + 1, 6)} {text}"
    if style.lower() == "title":
        return f"# {text}"
    if style.lower().startswith("list"):
        return f"- {text}"
    runs = [r for r in paragraph.runs if r.text.strip()]
    if runs and all(r.bold for r in runs):
        return f"**{text}**"
    return text


# ── PowerPoint ────────────────────────────────────────────────────────────────

def _pptx(data: bytes, filename: str) -> str:
    from pptx import Presentation

    presentation = Presentation(io.BytesIO(data))
    slides: list[str] = []
    for number, slide in enumerate(presentation.slides, start=1):
        lines: list[str] = []
        for shape in sorted(_shapes(slide.shapes), key=lambda s: ((s.top or 0), (s.left or 0))):
            if getattr(shape, "has_table", False) and shape.has_table:
                lines += markdown_table([[cell.text for cell in row.cells] for row in shape.table.rows])
            elif getattr(shape, "has_text_frame", False) and shape.has_text_frame:
                is_title = getattr(shape, "is_placeholder", False) and \
                    "title" in str(getattr(shape.placeholder_format, "type", "")).lower()
                for paragraph in shape.text_frame.paragraphs:
                    text = " ".join("".join(run.text for run in paragraph.runs).split())
                    if text:
                        lines.append(f"# {text}" if is_title else text)
                lines.append("")
        body = _join(lines).strip()
        if body:
            slides.append(f"[Page {number}]\n\n{body}")
    return "\n\n".join(slides)


def _shapes(shapes):
    for shape in shapes:
        if getattr(shape, "shape_type", None) is not None and str(shape.shape_type).endswith("GROUP (6)"):
            yield from _shapes(shape.shapes)
        elif hasattr(shape, "shapes"):
            yield from _shapes(shape.shapes)
        else:
            yield shape


# ── HTML / Markdown ───────────────────────────────────────────────────────────

_BLOCKS = {"p", "li", "dt", "dd", "pre", "blockquote", "caption", "address", "figcaption", "label"}


def _html(data: bytes, filename: str) -> str:
    import lxml.html

    from app.parsers import decode_text

    root = lxml.html.fromstring(decode_text(data) or "<html></html>")
    for node in root.xpath("//script|//style|//noscript|//template|//head"):
        node.drop_tree()
    lines: list[str] = []
    _walk_html(root, lines)
    return _join(lines)


def _walk_html(element, lines: list[str]) -> None:
    tag = element.tag.lower() if isinstance(element.tag, str) else ""
    text = lambda node: " ".join(node.text_content().split())  # noqa: E731
    if tag == "table":
        rows = [[text(cell) for cell in row.xpath("./th|./td")] for row in element.xpath(".//tr")]
        lines += markdown_table(rows)
        return
    if re.fullmatch(r"h[1-6]", tag):
        if text(element):
            lines += ["", f"{'#' * int(tag[1])} {text(element)}", ""]
        return
    if tag in _BLOCKS and not element.xpath(".//table"):
        if text(element):
            lines.append(("- " if tag == "li" else "") + text(element))
        return
    if element.text and element.text.strip():
        lines.append(" ".join(element.text.split()))
    for child in element:
        _walk_html(child, lines)
        if child.tail and child.tail.strip():
            lines.append(" ".join(child.tail.split()))


def _markdown(data: bytes, filename: str) -> str:
    from app.parsers import decode_text

    return decode_text(data)


# ── Embedded images ───────────────────────────────────────────────────────────

def _with_images(body: str, data: bytes, filename: str, fmt: str) -> str:
    """Append what the meaningful embedded images show (photos, stamps, scanned inserts).

    Icons and logos are skipped by size; an image whose text is already in the document adds only its
    description. At most MAX_DOCUMENT_IMAGES vision calls per file."""
    limit = get_settings().max_document_images
    if limit <= 0:
        return body
    try:
        from app.parsers.document_image_extractor import extract_images

        images = extract_images(data, fmt)          # type: ignore[arg-type]
    except Exception as exc:
        logger.info("%s: embedded images not extracted (%s)", filename, exc)
        return body
    from app.parsers.docling_parser import _image_is_large_enough_for_caption, _is_already_in_document
    from app.services.caption_service import read_image

    sections: list[str] = []
    for image in [img for img in images if _image_is_large_enough_for_caption(img.image_bytes)][:limit]:
        result = read_image(image.image_bytes, f"{image.label}.png", describe=True)
        if result["error"]:
            logger.info("%s: %s not read (%s)", filename, image.label, result["error"])
            continue
        parts = []
        if result["text"] and not _is_already_in_document(result["text"], body):
            parts.append(f"[Image OCR Text]\n{result['text']}")
        if result["description"]:
            parts.append(f"[Image Description]\n{result['description']}")
        if parts:
            sections.append(f"[Image: {image.label}]\n" + "\n\n".join(parts))
    return body + ("\n\n" + "\n\n".join(sections) if sections else "")
