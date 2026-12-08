"""
core/config.py
--------------
Centralised settings loaded from .env via Pydantic BaseSettings.
All other modules import from here — never read os.environ directly.
"""

from functools import lru_cache
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    # MongoDB Atlas
    mongodb_uri: str
    mongodb_database: str = "verito"

    # JWT
    jwt_secret: str
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 10080  # 7 days

    # Groq
    groq_api_key: str
    groq_model: str = "openai/gpt-oss-20b"
    groq_whisper_model: str = "whisper-large-v3"
    groq_timeout_seconds: float = 60.0
    groq_connect_timeout_seconds: float = 10.0
    groq_max_attempts: int = 5           # per request, for rate limits / timeouts / 5xx
    # The home-page assistant's own key. It also stands in for GROQ_API_KEY while that key's
    # daily quota is used up, so analysis keeps running. Empty = the assistant uses GROQ_API_KEY.
    groq_chatbot_api_key: str = ""

    # Report quality gate — see app/services/validation.py
    quality_gate_policy: str = "partial"          # warn | partial | block
    quality_max_fallback_ratio: float = 0.5       # share of LLM-assisted steps allowed to fall back
    quality_max_failed_file_ratio: float = 0.25   # share of evidence files allowed to fail extraction
    quality_max_rejected_findings: int = 0        # findings that failed validation

    # Gemini (vision: OCR + image descriptions; embeddings)
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.6-flash"
    # tried in order when the main model is overloaded (503), retired (404) or times out
    gemini_fallback_models: str = "gemini-flash-lite-latest,gemini-3.5-flash-lite"
    gemini_timeout_seconds: int = 45
    gemini_max_image_dimension: int = 1600

    # Embeddings — "gemini" (API, no local model: fits a 500 MiB server) or "local"
    # (sentence-transformers BAAI/bge-small-en-v1.5, needs requirements-local.txt).
    embedding_provider: str = "gemini"
    gemini_embedding_model: str = "gemini-embedding-001"
    embedding_dimension: int = 768

    # Qdrant Cloud — the collection name gets the provider and dimension appended
    # (e.g. verito_evidence_gemini768) so vectors of different models never mix.
    qdrant_url: str
    qdrant_api_key: str
    qdrant_collection: str = "verito_evidence"

    # Firebase
    firebase_project_id: str
    firebase_client_email: str
    firebase_private_key: str

    # CORS — the production frontend plus an optional regex for preview deployments,
    # e.g. https://verito-.*\.vercel\.app
    frontend_url: str = "http://localhost:3000"
    cors_origin_regex: str = ""

    # File storage — "local" (UPLOAD_DIR on disk, development) or "s3" (any S3-compatible
    # bucket: Backblaze B2, Cloudflare R2, AWS S3). Cloud servers have temporary disks.
    storage_backend: str = "local"
    upload_dir: str = "uploads"
    s3_endpoint: str = ""
    s3_region: str = ""
    s3_bucket: str = ""
    s3_access_key_id: str = ""
    s3_secret_access_key: str = ""
    max_upload_mb: int = 20                 # per file
    max_case_upload_mb: int = 50            # per investigation (protects the free storage quota)

    # Document parsing — "light" (pdfplumber / python-docx / python-pptx / lxml, small and fast)
    # or "docling" (higher fidelity, needs requirements-local.txt and several GB of RAM).
    document_parser: str = "light"
    max_vision_pages: int = 12              # scanned PDF pages sent to the vision model per file
    max_document_images: int = 6            # embedded images described per document
    ocr_engine: str = "gemini"              # gemini | easyocr (local only)

    # Orchestrator
    run_token_budget: int = 150_000         # LLM tokens one run may spend (Groq free plans: ~200k/day)
    max_research_rounds: int = 1            # reflection rounds of the Researcher agent
    llm_cache_hours: int = 72               # identical pipeline prompts reuse the stored reply
    run_stale_seconds: int = 120            # a run with no heartbeat for this long is resumable

    # Fair use on a public deployment — the free Groq / Gemini quotas are shared by every user.
    # 0 disables a limit; UNLIMITED_EMAILS (comma-separated) lists accounts without daily limits.
    max_runs_per_day: int = 3               # investigation runs started (or re-run) per user per 24 h
    max_questions_per_day: int = 40         # Ask Verito questions per user per 24 h
    max_user_storage_mb: int = 200          # evidence stored per user across all cases
    unlimited_emails: str = ""

    # Sample case — a finished case copied into a user's account in one click
    # (create it with: python -m scripts.publish_sample_case <investigation_id>).
    sample_case_id: str = ""

    # Read-only report links
    share_max_days: int = 30

    # Email through Brevo: welcome, password reset / changed, account deleted, report ready.
    # Empty BREVO_API_KEY = no emails (and "Forgot password" cannot deliver its link). The sender
    # must be verified in Brevo; without BREVO_SENDER_EMAIL the owner's ALERT_EMAIL is used.
    brevo_api_key: str = ""
    brevo_sender_email: str = ""
    alert_email: str = ""
    mail_sender_name: str = "Verito"
    password_reset_minutes: int = 30

    @property
    def mail_sender(self) -> str:
        return self.brevo_sender_email or self.alert_email

    # Deployment — "production" hides the API docs, drops the localhost CORS origins and refuses
    # to start with settings that would lose data or weaken sign-in (see production_problems).
    environment: str = "development"

    # Crash reports (Sentry); empty = off. See core/monitoring.py for what is never sent.
    sentry_dsn: str = ""

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() == "production"

    def production_problems(self) -> list[str]:
        """Settings that are fine on a laptop but unsafe on a public server."""
        problems = []
        if self.storage_backend != "s3" or not self.s3_bucket:
            problems.append('STORAGE_BACKEND must be "s3" with S3_BUCKET set: the server disk is temporary')
        if len(self.jwt_secret) < 32:
            problems.append("JWT_SECRET must be at least 32 characters (e.g. 64 random hex digits)")
        if "localhost" in self.frontend_url or "127.0.0.1" in self.frontend_url:
            problems.append("FRONTEND_URL must be the deployed site, not localhost")
        return problems


    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    """Return cached settings instance."""
    return Settings()  # type: ignore[call-arg]
