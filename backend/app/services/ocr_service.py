"""
services/ocr_service.py
------------------------
Visible-text extraction from images.

Engines (OCR_ENGINE):
  gemini  (default) — the Gemini vision model reads the text; no local model, so it
                      fits a 500 MiB cloud server. Tables keep their rows ("a | b").
  easyocr (local)   — EasyOCR + torch, for machines with the memory for it
                      (pip install -r requirements-local.txt).

Used by image_parser.py (image evidence) and the document parsers (scanned PDF
pages and embedded images).
"""

from __future__ import annotations

import os
from typing import Any

# Module-level singleton — loaded once on first use
_reader: Any | None = None

# Languages to recognise — extend as needed (e.g. ["en", "ta"] for Tamil)
_LANGUAGES: list[str] = os.environ.get("EASYOCR_LANGUAGES", "en").split(",")


def _get_reader() -> Any:
    """Lazy-load and return the EasyOCR Reader instance."""
    global _reader
    if _reader is None:
        try:
            import easyocr
        except ImportError as exc:
            raise ImportError(
                "easyocr is not installed. Run: pip install easyocr"
            ) from exc
        # gpu=True uses CUDA if available, False forces CPU
        use_gpu = os.environ.get("EASYOCR_GPU", "true").lower() not in {"false", "0", "no"}
        _reader = easyocr.Reader(_LANGUAGES, gpu=use_gpu, verbose=False)
    return _reader


def extract_text_from_image_bytes(image_bytes: bytes, filename: str = "image.png") -> str:
    """Visible text in an image ("" when there is none). Raises when the OCR engine is unavailable."""
    if not image_bytes:
        return ""
    from app.core.config import get_settings

    if get_settings().ocr_engine.lower() == "easyocr":
        return _to_lines(_get_reader().readtext(_prepare(image_bytes), detail=1, paragraph=False))
    from app.services.caption_service import read_image

    result = read_image(image_bytes, filename, describe=False)
    if result["error"] and not result["text"]:
        raise RuntimeError(result["error"])
    return result["text"]


def extract_text_from_path(image_path: str) -> str:
    """
    Run EasyOCR on an image file at the given path.

    Args:
        image_path: Absolute or relative path to the image file.

    Returns:
        Text in reading order, one visual line per line.
    """
    with open(image_path, "rb") as handle:
        return extract_text_from_image_bytes(handle.read())


_MAX_SIDE = 2400          # larger scans are downscaled: OCR time grows with pixel count, accuracy barely changes
_MIN_CONFIDENCE = 0.1     # drop recognitions that are almost certainly noise


def _prepare(image_bytes: bytes):
    """Decode any PIL-readable image (incl. TIFF/BMP/GIF/WEBP, CMYK or alpha) to an RGB array, capped in size."""
    try:
        import io

        import numpy as np
        from PIL import Image, ImageOps

        image = ImageOps.exif_transpose(Image.open(io.BytesIO(image_bytes)))
        image.seek(0)
        image = image.convert("RGB")
        if max(image.size) > _MAX_SIDE:
            image.thumbnail((_MAX_SIDE, _MAX_SIDE))
        return np.asarray(image)
    except Exception:
        return image_bytes        # let EasyOCR try its own decoder


def _to_lines(results: list) -> str:
    """Group word boxes into visual lines (top to bottom, left to right) so tables and forms keep their rows.
    Cells separated by a wide gap are joined with ' | '."""
    boxes = []
    for bbox, text, confidence in results:
        text = str(text).strip()
        if not text or confidence < _MIN_CONFIDENCE:
            continue
        ys, xs = [p[1] for p in bbox], [p[0] for p in bbox]
        boxes.append((min(ys), max(ys), min(xs), max(xs), text))
    boxes.sort(key=lambda b: (b[0] + b[1]) / 2)

    lines: list[dict] = []
    for top, bottom, left, right, text in boxes:
        middle, height = (top + bottom) / 2, max(bottom - top, 1)
        line = lines[-1] if lines else None
        if line and abs(middle - line["middle"]) <= 0.5 * max(height, line["height"]):
            line["items"].append((left, right, text))
        else:
            lines.append({"middle": middle, "height": height, "items": [(left, right, text)]})

    rendered = []
    for line in lines:
        items = sorted(line["items"])
        out = items[0][2]
        for (_, prev_right, _), (left, _, text) in zip(items, items[1:]):
            out += (" | " if left - prev_right > 1.5 * line["height"] else " ") + text
        rendered.append(out)
    return "\n".join(rendered)
