<div align="center">

<img src="docs/screenshots/hero.jpg" alt="Verito: Every clue, connected." width="100%">

<br>

<code>CASE Nº 0417 · VERITO · STATUS: LIVE · 10 AGENTS ON STANDBY</code>

<h1>VERITO</h1>

<b>An agentic AI investigation platform.</b><br>
Upload a case's evidence. Ten specialised AI agents read every file, test each theory against the records,<br>
argue the innocent explanation, and hand back a report where <b>every finding points to its source.</b>

<br><br>

<a href="https://verito-ai-investigation-platform.vercel.app"><b>Open the live app ↗</b></a>
&nbsp;·&nbsp;
<a href="#exhibit-b--the-agentic-workflow"><b>See the agents work</b></a>
&nbsp;·&nbsp;
<a href="#exhibit-c--how-the-ai-works-in-plain-words"><b>How the AI works</b></a>
&nbsp;·&nbsp;
<a href="#exhibit-e--measured-not-claimed"><b>The scorecard</b></a>

<br><br>

<table>
<tr>
<td align="center" width="25%"><h3>10</h3>specialised agents,<br>one orchestrator</td>
<td align="center" width="25%"><h3>0 / 3</h3>red herrings flagged<br>on a ground-truth case</td>
<td align="center" width="25%"><h3>64 / 64</h3>citations point at<br>real evidence</td>
<td align="center" width="25%"><h3>≈ 200 MiB</h3>peak memory on a free<br>0.1-CPU server</td>
</tr>
</table>

</div>

---

## Exhibit A · The case in 30 seconds

**The problem.** A fraud or misconduct case arrives as a pile of mixed evidence: spreadsheets, PDFs, email exports, chat logs, scanned letters, voice notes. Reading it takes days. A general chatbot reads it in seconds, but it invents facts and cannot show where an answer came from, so nobody can act on it.

**The approach.** Verito splits the work the way an investigation team would. An **orchestrator** plans the case, dispatches **ten agents** with one job each, and checks every result against the evidence before it reaches the report. One rule runs through the whole design:

> **The language model decides *what to look at*. Deterministic code does the matching, the arithmetic and the validation, so the AI cannot invent a finding.**

**The proof.** On a 29-file hospital procurement case with a hidden answer key, Verito found 11 of 15 planted facts, flagged **none** of the 3 red herrings, and every one of its 64 citations opens a real file at the quoted line. [See the scorecard ↓](#exhibit-e--measured-not-claimed)

---

## Exhibit B · The agentic workflow

<img src="docs/screenshots/agent-board-live.jpg" alt="The live agent board: nine of ten agents filed while the Evidence Researcher tests hypothesis H3" width="100%">

<sub>A real run on the sample case. Nine agents have filed; the <b>Evidence Researcher</b> is testing hypothesis H3 live. Every step streams to the browser as it happens.</sub>

### How a case flows through the agents

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontSize": "14px", "lineColor": "#e0654a", "primaryColor": "#1c1613", "primaryTextColor": "#f3ead8", "primaryBorderColor": "#6b5a4c"}}}%%
flowchart TD
    IN[/"Evidence files + the case question"/] --> COL
    COL["01 · Evidence Collector<br/>reads every file · OCR · speech-to-text · SHA-256"] --> ANA
    ANA["02 · Evidence Analyzer<br/>records · people · statements"] --> PLAN
    PLAN["03 · Case Planner<br/>case type + 3–5 testable hypotheses"] --> GATE
    GATE{{"Human checkpoint, optional<br/>the analyst approves or edits the plan"}}
    GATE --> TL & LK
    TL["04 · Timeline Builder<br/>orders every dated event"] --> VAL
    LK["05 · Evidence Linker<br/>cross-source reconciliation rules"] --> VAL
    VAL["06 · Finding Validator<br/>IDs, amounts, dates and quotes must match the files"] --> Q1
    Q1{"Hypotheses to test<br/>and AI budget left?"}
    Q1 -- yes --> RES["07 · Evidence Researcher<br/>search → judge → search again"]
    Q1 -- no --> Q2
    RES --> Q2{"Serious findings<br/>and AI budget left?"}
    Q2 -- yes --> CH["08 · Challenger<br/>argues the innocent explanation"]
    Q2 -- no --> SUB
    CH --> SUB["09 · Subject Analyzer<br/>people of interest"]
    SUB --> REP["10 · Report Generator<br/>a report a non-specialist can act on"]
    REP --> OUT[/"Cited report · PDF / Word / JSON · share links · Ask Verito"/]

    classDef ai fill:#3a1f17,stroke:#f07a5a,stroke-width:2px,color:#fbe9df
    classDef code fill:#11283a,stroke:#5aa9e6,stroke-width:2px,color:#e3f1fb
    classDef read fill:#2b2418,stroke:#e0b75e,stroke-width:2px,color:#f6ecd6
    classDef human fill:#f3ead8,stroke:#c9b892,color:#1c1613
    classDef orch fill:#1c1613,stroke:#e0654a,stroke-dasharray:5 4,color:#f3ead8
    classDef io fill:#1c1613,stroke:#6b5a4c,color:#f3ead8
    class ANA,PLAN,RES,CH ai
    class TL,LK,VAL code
    class COL,SUB,REP read
    class GATE human
    class Q1,Q2 orch
    class IN,OUT io
```

<table>
<tr>
<td>🟧 <b>LLM reasoning</b><br><sub>plans, judges, argues</sub></td>
<td>🟦 <b>Deterministic code</b><br><sub>no AI: matching, maths, validation</sub></td>
<td>🟨 <b>AI reads or writes</b><br><sub>OCR, transcripts, wording; the facts stay fixed</sub></td>
<td>⬜ <b>Human in the loop</b><br><sub>approve the plan, review each finding</sub></td>
<td>⬚ <b>Orchestrator decision</b><br><sub>logged with its reason</sub></td>
</tr>
</table>

### The task force

| Nº | Agent | Its one job | AI used |
|:-:|---|---|---|
| 01 | **Evidence Collector** | Reads each file (vision OCR for scans, Whisper for audio), fingerprints it with SHA-256 and indexes it. A file already read is reused. | vision · speech |
| 02 | **Evidence Analyzer** | Builds the case model: records, identities, people and the quotes they gave. | LLM, then validated |
| 03 | **Case Planner** | Names the case type and the objective, and writes 3–5 testable hypotheses, each with its own search queries. | LLM (rule fallback) |
| 04 | **Timeline Builder** | Puts every dated event from every source in order and flags the gaps. | none |
| 05 | **Evidence Linker** | Cross-checks sources with reconciliation rules: procurement, access logs, communications, documents, relationships. | none |
| 06 | **Finding Validator** | The gate. IDs, amounts and dates must appear in the cited files, quotes must be verbatim, calculations must recompute. Anything that fails is withheld. | **none, by design** |
| 07 | **Evidence Researcher** | Tests each hypothesis: search, judge, search again when the result is inconclusive. Keeps only quotes found word-for-word in the retrieved text. | LLM + search tools |
| 08 | **Challenger** | Writes the strongest innocent explanation for every serious finding, and what would confirm or refute it. | LLM (rule fallback) |
| 09 | **Subject Analyzer** | Profiles the people of interest from the validated findings. | LLM wording only |
| 10 | **Report Generator** | Writes the reader-first report: bottom line, findings, hypotheses, people, timeline, actions. | LLM wording only |

### How the orchestrator decides

<img src="docs/screenshots/dispatch-log.jpg" alt="Field notes for each agent beside the dispatch log, AI budget and run inspector" width="100%">

- **It runs a staged graph, not a fixed chain.** Timeline Builder and Evidence Linker run **in parallel** because both depend only on the case model.
- **Optional agents must earn their place.** The Researcher runs only when there are hypotheses to test, and the Challenger only when there are serious findings. Both also need the run's **AI token budget** (150k by default) to cover them.
- **Every choice is explained.** Each dispatch, skip, recovery and parallel step becomes an event in the **dispatch log**, streamed live and saved with the report.
- **Failures degrade gracefully.** If a required stage fails (collect, analyse, report), the run stops. Any other failure is recovered with a rule-based fallback and listed in the report's limitations, as the Analyzer's `USED FALLBACK` above shows.

---

## Exhibit C · How the AI works, in plain words

<img src="docs/screenshots/hypotheses.jpg" alt="Hypotheses tested: three contradicted and one supported, each with verbatim quotes from the evidence" width="100%">

<sub>The Case Planner wrote four hypotheses. The Evidence Researcher tested each one against the files: three <b>contradicted</b>, one <b>supported</b>, each with the exact quotes that decided it.</sub>

| The AI technique | What it means here | What keeps it honest |
|---|---|---|
| **Agentic orchestration** | Ten narrow agents, each with one job, coordinated by an orchestrator that decides what to run next. | Every decision is logged with its reason. A token budget caps the cost of every run. |
| **Hypothesis-driven reasoning** | The model turns the analyst's question into claims that can be proven or disproven. | The analyst can approve or edit the plan before any agent commits to it. |
| **Hybrid retrieval (RAG)** | Evidence is chunked and indexed twice in Qdrant: keyword (sparse) and meaning (dense, Gemini embeddings), fused with Reciprocal Rank Fusion. | The Researcher keeps a quote only if it appears **word-for-word** in the retrieved text. |
| **Tool-using research loop** | Search, assess, then search again with a better query when the answer is inconclusive. | A bounded number of rounds per hypothesis. |
| **Adversarial self-check** | A second agent argues the innocent side of every serious finding. | It must say what evidence would confirm or refute the concern. 17 of 17 serious findings got one. |
| **Deterministic validation** | Plain code re-checks every ID, amount, date, quote and calculation against the files. | No model is involved, so the model cannot argue its way past it. |
| **Multimodal input** | Scans and photos are read by a vision model; voice notes by Whisper. | Text from OCR is labelled, so the reader knows it may contain recognition errors. |
| **Grounded Q&A (Ask Verito)** | Streamed answers to questions about one case, with clickable citations. Voice questions are supported. | Each conversation is sealed to its case; other cases are never read. |

**Models:** Groq `openai/gpt-oss-20b` for reasoning (JSON mode), Groq Whisper for speech, Gemini Flash for vision OCR, `gemini-embedding-001` for embeddings. Answers are cached, requests are paced from rate-limit headers, and vision falls back to the next model when one is overloaded.

---

## Exhibit D · The tour

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/report.jpg" alt="Investigation report with risk gauge, bottom line and key numbers"><br>
<b>The report.</b> A bottom line a manager can read in a minute, the key numbers, an overall risk level, and Executive / Analyst views. Export as PDF, Word or JSON, or share a read-only link that expires.
</td>
<td width="50%" valign="top">
<img src="docs/screenshots/finding.jpg" alt="A finding with evidence chips, calculation, the Challenger's alternative explanation and source records"><br>
<b>A finding, fully argued.</b> The claim, the evidence files, the calculation shown in full, the Challenger's innocent explanation, how to verify it, and the exact source rows behind it.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/evidence-viewer.jpg" alt="Evidence viewer showing the cited passage highlighted inside the original email"><br>
<b>Click a citation, see the proof.</b> The source file opens at the quoted passage, highlighted, with its SHA-256 fingerprint and a link to the original file.
</td>
<td width="50%" valign="top">
<img src="docs/screenshots/ask-verito.jpg" alt="Ask Verito answering a question with evidence citations"><br>
<b>Ask Verito.</b> Ask anything about the case in plain language and get a structured answer. Every claim carries an evidence chip you can open.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/evidence-locker.jpg" alt="Evidence locker listing 29 files with records and fingerprints"><br>
<b>The evidence locker.</b> Every file with its exhibit number, record count and fingerprint, plus storage meters per case and per account.
</td>
<td width="50%" valign="top" align="center">
<img src="docs/screenshots/mobile.jpg" alt="Verito on a phone" width="58%"><br>
<b>Works on a phone.</b> A responsive layout with its own mobile navigation.
</td>
</tr>
</table>

**Also in the box:**
- **Analyst review.** Mark any finding confirmed, dismissed or needs follow-up.
- **What changed.** After a re-run, see the new, removed and changed findings, and the hypothesis verdicts that flipped.
- **Activity log.** Records who uploaded files, ran the agents, approved the plan, and reviewed, exported or shared the report, and when.
- **One-click sample case.** Opens a finished 29-file investigation without using any of your quota.
- **Verito Guide.** A home-page assistant that explains the product. It never sees any case.

---

## Exhibit E · Measured, not claimed

An **Accuracy Scorecard** ([`scripts/eval_report.py`](verito_backend/scripts/eval_report.py)) scores any finished report against an answer key. The sample case is a fictional 29-file hospital procurement fraud with **15 planted facts** and **3 red herrings**.

| Metric | First pipeline | Agentic orchestrator (v2) |
|---|:-:|:-:|
| Planted facts found | 11 / 15 | 11 / 15 |
| Red herrings wrongly flagged (medium / high) | 1 / 3 | **0 / 3** ¹ |
| Citations pointing at real evidence | 100 % | **100 %** (64 / 64) |
| Findings backed by source records | 100 % | **100 %** (38 / 38) |
| Hypotheses tested with grounded quotes | — | 4 (1 supported, 3 contradicted) |
| Serious findings given an innocent explanation | — | **17 / 17** |
| End-to-end run, 29 files, free plans | 25–32 min | **≈ 11 min** first run · **≈ 4.5 min** re-run |
| AI tokens per run | ≈ 60k | ≈ 68k first run · ≈ 25k re-run |
| Backend peak memory | several GB | **≈ 200 MiB** |

<sub>¹ Reached after two rule fixes the scorecard exposed: a password reset after failed sign-ins is now low priority, and a shared town or postal code no longer counts as a shared home address. Both have regression tests.</sub>

The 4 missed facts are reported openly in [`evals/results/latest.md`](verito_backend/evals/results/latest.md). They are the next targets.

---

## Exhibit F · Built like production

<table>
<tr>
<td width="50%" valign="top">

**Runs on free plans, by design**
- 0.1 CPU / 500 MiB backend. Light parsers replaced Docling + torch, which brought memory from several GB to ≈ 200 MiB.
- **Resumable runs.** Every event is persisted with a sequence number, so a refresh, a second tab or a server restart resumes the same live stream.
- **Stalled-run recovery** after a scale-to-zero. Files already read and AI answers already received are reused.
- Fair-use limits per user: 3 runs and 40 questions a day, plus per-file, per-case and per-account storage caps.

</td>
<td width="50%" valign="top">

**Security & privacy**
- Argon2 password hashing, JWT sessions, Google sign-in through Firebase.
- Brute-force protection on sign-in and password resets.
- Per-request **Content-Security-Policy nonce** and strict security headers.
- Reset tokens travel in the URL fragment, so they never reach a server log.
- Evidence in a private storage bucket, served through short-lived links. Every file fingerprinted with SHA-256.

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Automation**
- **CI on every push:** 223 backend tests, plus the frontend type check, lint and build.
- **Continuous deployment:** frontend to Vercel, backend to FastAPI Cloud.
- **Keep-alive job** so the free databases never suspend, and a **weekly compressed backup** of MongoDB to Backblaze B2 that keeps the last 8.
- Maintenance alerts by email when any check fails.

</td>
<td width="50%" valign="top">

**For real users**
- Branded transactional emails through Brevo: welcome, password reset, password changed, report ready, account deleted.
- Expiring read-only share links for readers without an account.
- Optional crash reporting (Sentry) with personal data stripped.
- Privacy page, account deletion and per-user data isolation.

</td>
</tr>
</table>

---

## Exhibit G · Architecture

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontSize": "14px", "lineColor": "#e0654a", "primaryColor": "#1c1613", "primaryTextColor": "#f3ead8", "primaryBorderColor": "#6b5a4c", "clusterBkg": "#2a211c", "clusterBorder": "#6b5a4c"}}}%%
flowchart LR
    USER(("Analyst")) --> FE
    subgraph VERCEL ["Vercel"]
        FE["TanStack Start · React 19<br/>server-rendered · CSP nonce"]
    end
    subgraph FAPI ["FastAPI Cloud · 0.1 CPU / 500 MiB"]
        API["FastAPI<br/>REST + live events (SSE)"] --> ORC["Orchestrator<br/>10 agents · budget · resume"]
    end
    FE -- "HTTPS · SSE" --> API
    FE --> FB["Firebase Auth<br/>Google sign-in"]
    ORC --> MDB[("MongoDB Atlas<br/>cases · run events · LLM cache")]
    ORC --> QD[("Qdrant Cloud<br/>hybrid vector search")]
    ORC --> B2[("Backblaze B2<br/>evidence · backups")]
    ORC --> GROQ["Groq<br/>gpt-oss-20b · Whisper"]
    ORC --> GEM["Gemini<br/>vision OCR · embeddings"]
    API --> BREVO["Brevo<br/>transactional email"]
    GHA["GitHub Actions<br/>CI · keep-alive · backup"] -.-> FAPI
    GHA -.-> B2

    classDef svc fill:#1c1613,stroke:#e0654a,color:#f3ead8
    classDef ext fill:#2b2418,stroke:#e0b75e,color:#f6ecd6
    class FE,API,ORC svc
    class FB,MDB,QD,B2,GROQ,GEM,BREVO,GHA ext
```

| Layer | Built with |
|---|---|
| **Frontend** | TanStack Start (React 19, server rendering), TanStack Router & Query, Tailwind CSS v4, Framer Motion, Firebase Auth |
| **Backend** | Python 3.12, FastAPI, Server-Sent Events, Motor (async MongoDB), Pydantic v2 |
| **AI** | Groq (gpt-oss-20b, Whisper), Gemini (Flash vision, embeddings), Qdrant hybrid search with RRF |
| **Evidence parsing** | pdfplumber, pypdfium2, python-docx, python-pptx, pandas, lxml, plus email (.eml / .msg), JSON, XML, ZIP, image and audio readers |
| **Data & storage** | MongoDB Atlas, Qdrant Cloud, Backblaze B2 (S3 API) |
| **Ops** | Vercel, FastAPI Cloud, GitHub Actions, Brevo, Sentry |

---

## Exhibit H · Run it yourself

**Try it live:** [verito-ai-investigation-platform.vercel.app](https://verito-ai-investigation-platform.vercel.app). Create a free account, then choose **Open the demo** to explore the finished sample case. It needs no files and uses none of your daily runs.

**Run it locally:**

```bash
# Backend: http://localhost:8000
cd verito_backend
python -m venv venv && venv\Scripts\activate         # macOS / Linux: source venv/bin/activate
pip install -r requirements-dev.txt
copy .env.example .env                                # macOS / Linux: cp; then fill in the keys
uvicorn app.main:app --reload --port 8000

# Frontend: http://localhost:3000
cd verito_frontend
npm ci
copy .env.example .env.local                          # set VITE_API_BASE_URL=http://localhost:8000/api
npm run dev
```

**Test and evaluate:**

```bash
cd verito_backend
python -m pytest                                       # offline suite, no network needed
python -m scripts.eval_report --investigation <id>     # Accuracy Scorecard for any finished case
```

Deploying your own copy on free plans is covered step by step in [DEPLOYMENT.md](DEPLOYMENT.md).

<details>
<summary><b>Project structure</b></summary>

```
verito_backend/
  app/
    agents/          the 10 agents: collector · analyzer · planner · timeline · linker ·
                     validator · researcher · challenger · subject · report_generator
    workflows/       pipeline.py (the orchestrator) · runs.py (events, resume, plan approval, cancel)
    services/        reconciliation/ (deterministic cross-checks) · validation.py (the evidence gate)
                     vector_store.py (hybrid search) · llm_service.py (pacing, cache, budget)
    parsers/         PDF, Office, CSV, email, JSON, XML, ZIP, image and audio readers
    api/             auth · investigations · evidence · reports · shares · chat · usage
    emails/          branded email templates and Brevo delivery
  evals/             answer key and scorecard results for the sample case
  scripts/           scorecard, smoke run, backup, keep-alive, storage check
  tests/             223 offline tests
verito_frontend/
  src/routes/        landing · sign-in · workspace · shared report · password reset · privacy
  src/components/    case workspace, agent board, report, evidence viewer, Ask Verito
.github/workflows/   ci.yml · keepalive.yml · backup.yml
```

</details>

<details>
<summary><b>API reference</b> (prefix <code>/api</code>)</summary>

| Method | Path | Purpose |
|---|---|---|
| POST | `/investigations` | create a draft case |
| POST | `/evidence/upload/{id}` | add evidence files |
| GET | `/evidence/{id}/{evidence_id}` | extracted text, SHA-256 and a download link |
| POST | `/investigations/{id}/run` | start the agents (`{"review_plan": true}` pauses for plan approval) |
| POST | `/investigations/{id}/plan/approve` | continue with the approved or edited hypotheses |
| POST | `/investigations/{id}/run/resume` · `/run/cancel` | resume a stalled run · stop a running one |
| GET | `/investigations/{id}/stream?after=N` | live agent events, decisions and budget (SSE) |
| GET | `/reports/{id}` · `/reports/{id}/export/{pdf\|docx\|json}` | the report and its exports |
| PUT | `/reports/{id}/findings/{fid}/review` | confirmed · dismissed · needs follow-up |
| POST | `/chat/{id}/stream` · `/chat/transcribe` | Ask Verito answers · voice to text |
| POST · GET · DELETE | `/reports/{id}/shares` | create, list and revoke read-only links |
| GET | `/shared/{token}` | a shared report, no sign-in needed |
| GET | `/investigations/{id}/activity` | the audit trail |
| POST | `/investigations/sample` | open the one-click sample case |
| GET | `/usage` | runs, questions and storage left |
| GET | `/health` | liveness and configuration summary |

</details>

---

<div align="center">
<sub>All people, companies and records in the sample case are fictional.<br>
<b>Verito</b> · Connect clues. Reconstruct events. Reveal the truth.</sub>
</div>
