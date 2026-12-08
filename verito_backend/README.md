# VERITO Backend

FastAPI service for VERITO, an agentic investigation platform. You upload a case's evidence. An
**orchestrator** then plans the investigation, sends ten specialised agents to work, checks every result
against the evidence, and writes a report a non-specialist can read and act on.

Built to run on free plans: FastAPI Cloud Hobby (0.1 CPU / 500 MiB), MongoDB Atlas M0,
Qdrant Cloud free tier, Backblaze B2 (10 GB free), and the free tiers of Groq and Gemini.

## Tech stack

| Concern | Choice | Why |
|---|---|---|
| API | FastAPI, SSE | async; streams live agent events |
| Database | MongoDB Atlas (Motor) | cases, reports, run events, LLM cache |
| Search | Qdrant Cloud, **hybrid** | keyword (sparse, IDF on the server) + semantic (dense), fused with RRF |
| LLM | Groq `openai/gpt-oss-20b` | fast, free tier; JSON mode; Whisper for audio |
| Vision + embeddings | Gemini (`gemini-*-flash` with fallbacks, `gemini-embedding-001`) | OCR and embeddings without local models |
| File storage | S3-compatible (Backblaze B2) or local disk | cloud disks are temporary |
| Parsing | pdfplumber, pypdfium2, python-docx, python-pptx, lxml, pandas | about 200 MiB peak, roughly 50–100× faster than Docling |

## Project structure

```
app/
  agents/          collector · analyzer · planner · timeline · linker · validator ·
                   researcher · challenger · subject · report_generator
  workflows/
    pipeline.py    the Orchestrator: stage groups, policies, decisions, budget
    runs.py        run lifecycle: persisted events, heartbeat, resume, plan approval, cancel
  services/
    reconciliation/  deterministic cross-checks (procurement, access, communications, …)
    validation.py    the evidence gate every finding must pass
    vector_store.py  hybrid Qdrant search · embedding_service.py · caption_service.py (vision)
    storage.py       local / S3 storage · llm_service.py (retries, pacing, cache, budget, streaming)
  parsers/         document_parser.py (light), email/msg/csv/excel/json/xml/zip/image parsers
  api/             auth · investigations (+ run controls, SSE) · evidence · reports · chat
evals/             ground-truth case specs for the Accuracy Scorecard
scripts/           eval_report.py · smoke_case.py · run_pipeline.py
tests/             offline unit + pipeline tests; live checks opt-in
```

## Setup (local)

```bash
cd verito_backend
python -m venv venv && venv\Scripts\activate        # Windows   (source venv/bin/activate elsewhere)
pip install -r requirements-dev.txt
copy .env.example .env                               # then fill in the keys
uvicorn app.main:app --reload --port 8000
```

`requirements-local.txt` adds the optional heavy extras (Docling, EasyOCR, local embeddings) for a
powerful machine. Turn them on with `DOCUMENT_PARSER=docling`, `OCR_ENGINE=easyocr` or `EMBEDDING_PROVIDER=local`.

## How an investigation works

```
 upload ─► Collector ─► Analyzer ─► Planner ──(optional: analyst approves / edits the plan)
                                        │
              ┌── Timeline ──┐ (parallel)
              └── Linker  ───┴─► Validator ─► Researcher? ─► Challenger? ─► Subject ─► Report
```

| Agent | What it does | AI? |
|---|---|---|
| Evidence Collector | reads each file from storage, extracts the text (vision for scans, Whisper for audio), fingerprints it, indexes it; reuses files already indexed | vision |
| Evidence Analyzer | builds the case model (records, identities); reads narrative text for people and quotes | LLM, validated |
| **Case Planner** | case type, objective, 3–5 testable hypotheses with search queries | LLM (rule fallback) |
| Timeline Builder / Evidence Linker | sequence of events; cross-source reconciliation (deterministic rules) | minimal |
| Finding Validator | IDs, amounts and dates must appear in the cited files, quotes must be verbatim, calculations must recompute | none |
| **Evidence Researcher** | tests each hypothesis: search → assess → follow-up search when inconclusive; keeps only quotes found word-for-word in retrieved passages | LLM + tools |
| **Challenger** | the strongest innocent explanation for each high/medium finding, plus what would confirm or refute it | LLM (rule fallback) |
| Subject Analyzer / Report Generator | people of interest; the reader-first report | LLM wording only |

**How the orchestrator decides**
- Required stages (collector, analyzer, report) stop the run if they fail. Any other failure is recovered from and listed under the report's limitations.
- The Researcher and Challenger run only when they add value (there are hypotheses to test, or serious findings to challenge) **and** the run's token budget covers them (`RUN_TOKEN_BUDGET`, default 150k, which fits Groq's free daily limit).
- Every choice becomes an `orchestrator_decision` event, shown live in the UI and saved with the report.
- The LLM decides *what to look at*. Deterministic code does the matching, arithmetic and validation, so the AI cannot invent a finding.

**Built for free plans**
- **Run state is persisted.** Every event goes to `run_events` with a sequence number, and the SSE stream reads it from there. A refresh, a second tab or another replica sees the same run, and reconnects resume with `?after=<seq>`.
- **Stalled runs can be resumed.** A run whose heartbeat stops (for example, the server scaled to zero) is reported as `stalled`. **Resume** reuses files already indexed (same SHA-256) and cached LLM replies (`llm_cache`, TTL index), so it costs very little.
- **Retries and fallbacks.** Groq requests are paced from its rate-limit headers. Gemini vision falls back to the next model when one is overloaded (503) or retired (404). Embeddings are batched and paced.
- **Files.** Originals go to object storage, and each case has a size limit (`MAX_CASE_UPLOAD_MB`).

## API (prefix `/api`)

| Method | Path | |
|---|---|---|
| POST | `/investigations` | create a **draft** case |
| POST | `/evidence/upload/{id}` | add files (per-file and per-case limits) |
| GET | `/evidence/{id}/{evidence_id}` | extracted text, SHA-256 and a download link (evidence viewer) |
| POST | `/investigations/{id}/run` | start the agents `{"review_plan": bool}` |
| POST | `/investigations/{id}/plan/approve` | continue a paused run `{"hypotheses": [...]}` |
| POST | `/investigations/{id}/run/resume` · `/run/cancel` | resume a stalled run / stop a running one |
| GET | `/investigations/{id}/stream?after=N` | SSE: agent activity, decisions, plan, budget (attach-only) |
| GET | `/reports/{id}` · `/reports/{id}/export/{pdf\|docx\|json}` | the report |
| PUT | `/reports/{id}/findings/{fid}/review` | analyst decision: confirmed / dismissed / needs_follow_up |
| POST | `/chat/{id}/stream` · `/chat/transcribe` | streamed answers with citations · voice → text |
| DELETE | `/chat/{id}` | clear the conversation |
| POST | `/investigations/sample` | open the one-click sample case (copied from `SAMPLE_CASE_ID` on first use) |
| GET | `/investigations/{id}/activity` | audit trail: who did what, and when |
| POST · GET · DELETE | `/reports/{id}/shares` · `/reports/{id}/shares/{token}` | create (1–30 days), list and revoke read-only links |
| GET | `/shared/{token}` · `/shared/{token}/export/{fmt}` | **public**: the shared report and its download (no sign-in) |
| GET | `/usage` | runs and questions left today, storage used (fair-use limits) |
| GET | `/health` | liveness and configuration summary (used to wake the server) |

Starting a run (`start` / `re-run`) and asking a question spend one unit of the user's rolling 24-hour
allowance (`MAX_RUNS_PER_DAY`, `MAX_QUESTIONS_PER_DAY`). Once it is used up, the API answers `429` and says when
more becomes available. Accounts in `UNLIMITED_EMAILS` are exempt. A re-run's report includes `changes`
(findings new / no longer reported / changed, flipped hypothesis verdicts, files added or removed). Analyst
reviews follow their finding across re-runs (`services/report_diff.py`).

## Tests, evals and tools

```bash
python -m pytest                                   # offline suite (no network)
set RUN_LIVE_INTEGRATION=1 && python -m pytest tests/test_qdrant.py tests/test_embedding.py   # live checks
python -m scripts.smoke_case ../CASE_FILES --keep   # full live run + Accuracy Scorecard
python -m scripts.eval_report --investigation inv_xxx --out evals/results/latest.md
python -m scripts.publish_sample_case inv_xxx      # make a finished case the one-click sample case
python -m scripts.check_storage                    # bucket write / read / permanent delete
```

The **Accuracy Scorecard** (`scripts/eval_report.py`) scores a report against `evals/tmh_procurement_case.json`
(the answer key for `CASE_FILES`). It measures:
- **recall:** how many of the 15 ground-truth facts were found
- **false positives:** how many of the 3 red herrings were wrongly flagged
- **citation validity:** whether every cited file exists in the case
- **grounding:** whether each finding comes with its source records

Never upload the answer key as evidence.

## Deployment

See [../DEPLOYMENT.md](../DEPLOYMENT.md). In short: `cd verito_backend && fastapi login && fastapi deploy`, then set the
variables from `.env.example` with `fastapi cloud env set --secret NAME "value"`.
