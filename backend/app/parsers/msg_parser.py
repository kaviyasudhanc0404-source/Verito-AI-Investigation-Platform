"""
parsers/msg_parser.py
----------------------
Extract structured text from Outlook message files (.msg) using extract-msg.

The message is rendered exactly like an .eml message, so it becomes an email
record the rest of the pipeline understands:

    [Email 1] Date: 2026-04-23T18:47:12+05:30 | From: … | To: … | CC: … | Subject: …
    <plain-text body>
    Attachments: a.pdf, b.xlsx
    [Attachment: a.pdf]
    <parsed text of the attachment>

The body falls back from plain text to HTML (tags stripped). Attachments are
parsed with the shared dispatch (app.parsers.render_attachments); an attached
Outlook item is rendered as a nested message.

Separate from email_parser.py (.eml via Python stdlib).
.msg uses Microsoft's Compound Document format → requires the extract-msg library.
"""

from __future__ import annotations

import os
import tempfile
from html.parser import HTMLParser

from app.parsers import format_record, render_attachments


class _Stripper(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []

    def handle_data(self, data: str) -> None:
        self.parts.append(data)


def parse(file_bytes: bytes, filename: str = "email.msg") -> str:
    try:
        import extract_msg  # pip install extract-msg
    except ImportError as exc:
        raise ImportError("extract-msg is not installed. Run: pip install extract-msg") from exc

    # Some extract-msg versions need a real file path
    with tempfile.NamedTemporaryFile(suffix=".msg", delete=False) as tmp:
        tmp.write(file_bytes)
        tmp_path = tmp.name
    try:
        try:
            msg = extract_msg.openMsg(tmp_path) if hasattr(extract_msg, "openMsg") else extract_msg.Message(tmp_path)
        except Exception as exc:
            raise ValueError(f"not a readable Outlook message ({' '.join(str(exc).split())[:120]})") from exc
        try:
            return "\n".join([f"[Email Evidence: {filename}]", "Messages: 1", "", *_render(msg, 1)]).strip()
        finally:
            try:
                msg.close()
            except Exception:
                pass
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def _render(msg, index: int) -> list[str]:
    headers = [
        ("Date", _date(msg)),
        ("From", _text(getattr(msg, "sender", ""))),
        ("To", _text(getattr(msg, "to", ""))),
        ("CC", _text(getattr(msg, "cc", ""))),
        ("Subject", " ".join(_text(getattr(msg, "subject", "")).split())),
    ]
    lines = [format_record("Email", index, headers), _body(msg) or "(No readable body)"]

    attachments, nested = [], []
    for att in getattr(msg, "attachments", None) or []:
        name = _attachment_name(att)
        data = getattr(att, "data", None)
        if isinstance(data, (bytes, bytearray)):
            attachments.append((name, bytes(data)))
        elif data is not None and hasattr(data, "body"):          # an attached Outlook item
            nested.append((name, data))
        else:
            attachments.append((name, b""))
    names = [name for name, _ in attachments] + [name for name, _ in nested]
    if names:
        lines.append(f"Attachments: {', '.join(names)}")
    lines += render_attachments(attachments)
    for name, item in nested:
        lines += ["", f"[Attachment: {name}]", *_render(item, index + 1)]
    return lines


def _body(msg) -> str:
    body = _text(getattr(msg, "body", "")).strip()
    if body:
        return body
    for attr in ("htmlBody", "html_body"):
        raw = getattr(msg, attr, None)
        if raw:
            html = raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else str(raw)
            stripper = _Stripper()
            stripper.feed(html)
            text = " ".join(" ".join(stripper.parts).split())
            if text:
                return text
    return ""


def _date(msg) -> str:
    value = getattr(msg, "date", None)
    if value is None:
        return ""
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return str(value).strip()


def _attachment_name(att) -> str:
    for attr in ("longFilename", "long_filename", "shortFilename", "short_filename", "name"):
        value = getattr(att, attr, None)
        if value:
            return str(value)
    return "unnamed_attachment"


def _text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace")
    return str(value)
