"""
schemas/investigation.py
-------------------------
Request and response schemas for investigation endpoints.
"""

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel

from app.schemas.agent import AgentRunResponse
from app.schemas.chat import ChatMessageResponse
from app.schemas.evidence import EvidenceItemResponse
from app.schemas.report import ReportResponse

InvestigationStatus = Literal["draft", "processing", "awaiting_approval", "complete", "failed"]


class CreateInvestigationRequest(BaseModel):
    title: str
    prompt: str


class UpdateInvestigationRequest(BaseModel):
    title: Optional[str] = None
    pinned: Optional[bool] = None
    prompt: Optional[str] = None


class StartRunRequest(BaseModel):
    review_plan: bool = False          # pause after planning so the analyst can approve / edit the plan


class ApprovePlanRequest(BaseModel):
    hypotheses: Optional[list[str]] = None   # edited hypothesis statements (None = approve as is)
    objective: Optional[str] = None


class RunInfo(BaseModel):
    """The latest run of the agents: its state, the orchestrator's decisions, plan and AI budget."""
    run_id: str = ""
    status: str = "none"               # none | running | stalled | awaiting_approval | completed | failed | cancelled
    review_plan: bool = False
    started_at: Optional[datetime] = None
    finished_at: Optional[datetime] = None
    last_seq: int = 0
    decisions: list[dict] = []
    plan: dict = {}
    budget: dict = {}

    @classmethod
    def from_doc(cls, inv: dict, state: str) -> "RunInfo":
        run = inv.get("run") or {}
        return cls(run_id=run.get("run_id", ""), status=state, review_plan=run.get("review_plan", False),
                   started_at=run.get("started_at"), finished_at=run.get("finished_at"),
                   last_seq=run.get("last_seq", 0), decisions=run.get("decisions", [])[-100:],
                   plan=run.get("plan") or {}, budget=run.get("budget") or {})


class InvestigationResponse(BaseModel):
    """Full investigation returned to the frontend — matches CaseRecord shape."""
    id: str
    title: str
    prompt: str
    status: InvestigationStatus
    pinned: bool = False
    sample: bool = False                # the one-click sample case
    created_at: datetime
    evidence: list[EvidenceItemResponse] = []
    runs: list[AgentRunResponse] = []
    report: Optional[ReportResponse] = None
    chat: list[ChatMessageResponse] = []
    run: RunInfo = RunInfo()


class InvestigationListItem(BaseModel):
    """Lightweight item for the sidebar list."""
    id: str
    title: str
    status: InvestigationStatus
    pinned: bool = False
    sample: bool = False
    created_at: datetime

    @classmethod
    def from_doc(cls, doc: dict) -> "InvestigationListItem":
        return cls(id=doc["_id"], title=doc["title"], status=doc["status"], pinned=doc.get("pinned", False),
                   sample=doc.get("sample", False), created_at=doc["created_at"])
