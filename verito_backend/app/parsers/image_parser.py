"""
parsers/image_parser.py
------------------------
Image evidence (scans, photos, screenshots) → text.

One vision call returns both the visible text and a short factual description:

    [Image Evidence: gate_register.jpg]

    OCR TEXT:
    412 | 06/04/26 | 09:10 | TN 45 BK 3318
    …

    IMAGE DESCRIPTION:
    A handwritten vehicle register page …

With OCR_ENGINE=easyocr (local machines only) EasyOCR reads the text and the
vision model only describes the scene.
"""

from app.core.config import get_settings


def parse(file_bytes: bytes, filename: str = "image.jpg") -> str:
    from app.parsers import parse_warning
    from app.services.caption_service import read_image

    parts: list[str] = [f"[Image Evidence: {filename}]"]
    if get_settings().ocr_engine.lower() == "easyocr":
        from app.services.ocr_service import extract_text_from_image_bytes

        text = extract_text_from_image_bytes(file_bytes, filename).strip()
        result = read_image(file_bytes, filename, describe=True)
        result["text"] = text
    else:
        result = read_image(file_bytes, filename, describe=True)

    text, description = result["text"], result["description"]
    parts.append(f"OCR TEXT:\n{text or '(No visible text detected)'}")
    if description:
        parts.append(f"IMAGE DESCRIPTION:\n{description}")
    if result["error"]:
        parts.append(parse_warning(f"the image could not be fully read - {result['error']}"))
    if not text and not description:
        if result["error"]:
            raise RuntimeError(f"the image could not be read ({result['error']})")
        return ""                 # nothing readable: the collector reports the file as empty
    return "\n\n".join(parts)
