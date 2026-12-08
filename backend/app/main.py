"""
main.py
-------
FastAPI application entry point for VERITO backend.
Registers all routers, configures CORS, and manages the MongoDB lifecycle.
"""

import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import assistant, auth, investigations, evidence, agents, reports, chat, shares, usage
from app.core.config import get_settings
from app.core.monitoring import init_monitoring
from app.database.mongodb import connect, disconnect, ensure_indexes

settings = get_settings()
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

# A misconfigured production server stops here, loudly, instead of losing uploads later.
if settings.is_production and (problems := settings.production_problems()):
    raise RuntimeError("Unsafe production settings:\n  - " + "\n  - ".join(problems))

if settings.is_production and not (settings.brevo_api_key and settings.mail_sender):
    logging.getLogger(__name__).warning(
        "Email is off (BREVO_API_KEY / BREVO_SENDER_EMAIL not set): password reset links cannot be sent")

VERSION = "2.0.0"
init_monitoring(settings, release=VERSION)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Connect to MongoDB (and make sure its indexes exist) on startup, disconnect on shutdown."""
    await connect()
    try:
        await ensure_indexes()
    except Exception:                                    # never block start-up on an index build
        logging.getLogger(__name__).exception("Index creation failed")
    yield
    await disconnect()


app = FastAPI(
    title="VERITO API",
    description="AI Investigation Platform — Backend API",
    version=VERSION,
    lifespan=lifespan,
    # The interactive API docs list every endpoint: available while developing, hidden in production.
    **({"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_production else {}),
)

# ── CORS ──────────────────────────────────────────────────────────────────────
DEV_ORIGINS = [] if settings.is_production else ["http://localhost:3000", "http://localhost:5173"]
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip().rstrip("/") for o in settings.frontend_url.split(",") if o.strip()] + DEV_ORIGINS,
    allow_origin_regex=settings.cors_origin_regex or None,     # e.g. Vercel preview deployments
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────────────────────
API_PREFIX = "/api"

app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(investigations.router, prefix=API_PREFIX)
app.include_router(evidence.router, prefix=API_PREFIX)
app.include_router(agents.router, prefix=API_PREFIX)
app.include_router(reports.router, prefix=API_PREFIX)
app.include_router(chat.router, prefix=API_PREFIX)
app.include_router(shares.router, prefix=API_PREFIX)
app.include_router(usage.router, prefix=API_PREFIX)
app.include_router(assistant.router, prefix=API_PREFIX)


# ── Health check ──────────────────────────────────────────────────────────────
@app.get("/health", tags=["Health"])
async def health_check() -> dict:
    """Liveness check. The frontend calls it on page load to wake a scaled-to-zero server early."""
    from app.services.storage import get_storage

    return {
        "status": "ok", "service": "VERITO API", "version": app.version,
        "storage": get_storage().name, "parser": settings.document_parser,
        "embeddings": settings.embedding_provider, "model": settings.groq_model,
        "sample_case": bool(settings.sample_case_id),
    }
