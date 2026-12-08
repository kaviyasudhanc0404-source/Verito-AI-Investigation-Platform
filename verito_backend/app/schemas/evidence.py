"""
schemas/evidence.py
-------------------
Request and response schemas for evidence endpoints.
"""

from typing import Literal, Optional

from pydantic import BaseModel


class EvidenceItemResponse(BaseModel):
    """Matches the frontend EvidenceItem type."""
    id: str         # evidence_id: E-001, E-002, …
    name: str       # original filename
    kind: Literal["doc", "image", "audio", "text", "chat", "map", "video"]
    size: Optional[int] = None
    sha256: str = ""                    # fingerprint of the uploaded file
    status: str = "uploaded"            # uploaded | indexed | indexed_with_warnings | empty | failed
    records: int = 0
    notes: list[str] = []
    shared: bool = False                # a sample-case file stored once for everyone (not the user's storage)

    @classmethod
    def from_doc(cls, doc: dict) -> "EvidenceItemResponse":
        ingestion = doc.get("ingestion") or {}
        notes = ([ingestion["error"]] if ingestion.get("error") else []) + list(ingestion.get("warnings", []))
        return cls(id=doc["evidence_id"], name=doc["filename"], kind=doc["kind"], size=doc.get("size_bytes"),
                   sha256=doc.get("sha256", ""), status=ingestion.get("status", "uploaded"),
                   records=ingestion.get("records", 0), notes=notes[:4],
                   shared=bool(doc.get("shared_storage")))


class EvidenceTextResponse(BaseModel):
    """The text Verito extracted from one evidence file (for the evidence viewer)."""
    id: str
    name: str
    kind: str
    sha256: str = ""
    status: str = "uploaded"
    text: str = ""
    truncated: bool = False
    download_url: Optional[str] = None
