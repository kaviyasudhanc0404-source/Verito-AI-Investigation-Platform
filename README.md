# VERITO — Agentic AI Investigation Platform

Upload a case's evidence (spreadsheets, PDFs, emails, chat exports, scans, audio). An **orchestrator** then:
- plans the investigation
- dispatches ten specialised agents
- checks every result against the evidence
- writes a report that a non-specialist can read, challenge and act on

**The LLM decides *what to look at*. Deterministic code does the matching, the arithmetic and the
validation, so the AI cannot invent a finding.**

## What makes it different

| | |
|---|---|
| 🧭 **A real orchestrator** | A planning agent writes testable hypotheses. Agents run as a staged graph (Timeline and Linker in parallel). Optional agents are dispatched only when they add value and the AI budget allows. Every decision is streamed live with its reason. |
| 🔎 **Grounded research** | The Researcher searches the evidence (hybrid keyword + semantic retrieval), judges each hypothesis, searches again when the result is inconclusive, and keeps only quotes found **word-for-word** in the retrieved text. |
| ⚖️ **A built-in Challenger** | Every serious finding gets its strongest innocent explanation, plus what would confirm or refute it, before anyone acts on it. |
| 🧑‍⚖️ **Human in the loop** | Optional plan approval (edit the hypotheses before the agents continue). Each finding can be marked confirmed, dismissed or needs follow-up; dismissed findings leave the exported report. |
| 📊 **Measured accuracy** | An Accuracy Scorecard scores reports against a ground-truth case: recall of known facts, red herrings wrongly flagged, citation validity and grounding. |
| 🔐 **Evidence integrity** | Every file is fingerprinted with SHA-256 on upload. Every citation opens the source with the quoted passage highlighted. An activity log records who added files, ran the agents, approved the plan, and reviewed, exported or shared the report, and when. |
| 🔁 **What changed** | After new evidence and a re-run, the report shows which findings are new, gone or changed and which hypothesis verdicts flipped. Analyst reviews stay on the right findings. |
| 🔗 **Ready for real users** | One-click sample case (no files needed). Expiring read-only report links for people without an account. Daily fair-use limits and storage meters, so visitors cannot use up the free AI and storage quotas. |
| 🪶 **Runs on free plans** | 0.1 CPU / 500 MiB backend (about 200 MiB peak). Runs are resumable after a scale-to-zero. Files already read and AI answers already received are reused. LLM caching, token budgets and vision-model fallback are built in. |

## The workspace

**Overview** (case question, evidence with fingerprints, storage meter, activity log) → **Investigation** (Start, with an optional plan review; live agent graph, orchestrator decisions, AI budget, Run Inspector; Resume / Stop / Re-run) → **Report** (executive / analyst views, findings with alternative explanations, what changed since the last run, hypotheses tested, people of interest, timeline, case map, PDF / Word / JSON export, read-only share links) → **Ask Verito** (streamed answers with clickable citations; voice input).

No evidence to hand? **Try a sample case** opens a finished 29-file hospital procurement investigation in a few seconds.

## Architecture

```
Vercel (TanStack Start, React 19)  ──HTTPS / SSE──►  FastAPI Cloud (orchestrator + agents)
                                                        │      │        │         │
                                         MongoDB Atlas ◄┘ Qdrant Cloud  Backblaze B2  Groq · Gemini
                                     (cases, run events,  (hybrid search) (evidence    (LLM, Whisper,
                                      reports, LLM cache)                 files)       vision, embeddings)
```

## Accuracy Scorecard

Measured on `CASE_FILES`: a 29-file hospital procurement case with 15 ground-truth facts and 3 red herrings.

| Metric | Previous pipeline | Agentic orchestrator (v2) |
|---|---|---|
| Ground-truth facts found | 11 / 15 | 11 / 15 |
| Red herrings wrongly flagged (medium/high) | 1 / 3 | **0 / 3** ¹ |
| Citations pointing at real evidence | 100 % | 100 % (64 / 64) |
| Findings backed by source records | 100 % | 100 % (38 / 38) |
| Hypotheses tested with grounded quotes | — | 4 (1 supported, 3 contradicted) |
| Serious findings given an innocent explanation | — | 17 of 17 |
| End-to-end run time (29 files, free tiers) | 25–32 min | **≈ 11 min** first run · **≈ 4.5 min** re-run (cached reads and AI answers) |
| AI tokens per run | ≈ 60k | ≈ 68k first run · ≈ 25k re-run |
| Backend peak memory | several GB (Docling + torch) | **≈ 200 MiB** |

¹ After two rule fixes found by the scorecard. A password reset that follows failed sign-ins is now reported as low priority, and a shared town or postal code no longer counts as a shared home address. Both have regression tests.

Reproduce: `cd verito_backend && python -m scripts.smoke_case ../CASE_FILES` (or score any finished case with
`python -m scripts.eval_report --investigation <id>`).

## Repository

| Path | |
|---|---|
| [verito_backend/](verito_backend/README.md) | FastAPI service: orchestrator, agents, parsers, evals, tests |
| [verito_frontend/](verito_frontend/) | TanStack Start web app |
| [DEPLOYMENT.md](DEPLOYMENT.md) | step-by-step free deployment (Vercel + FastAPI Cloud) |
| `CASE_FILES/` | the sample case (fictional). `CASE_FILES_ANSWER_KEY.md` is its answer key; never upload it as evidence |
