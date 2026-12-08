# Deploying VERITO on free plans

| Part | Service (free plan) | What you need |
|---|---|---|
| Frontend | **Vercel Hobby** | the `verito_frontend` folder |
| Backend | **FastAPI Cloud Hobby** (0.1 CPU / 500 MiB, scale to zero) | the `backend` folder |
| Database | MongoDB Atlas M0 (512 MB) | connection string |
| Vector search | Qdrant Cloud free cluster (1 GB) | URL + API key |
| Evidence files | Backblaze B2 (10 GB) | bucket + application key |
| AI | Groq (LLM, Whisper) + Gemini (vision, embeddings) | API keys |
| Sign-in | Firebase Auth (Spark) | web config + service account |

The backend has been measured at about 200 MiB peak while parsing a 29-file case, so it fits the 500 MiB plan.

---

## 1. Prepare the services

1. **MongoDB Atlas → Network Access:** allow `0.0.0.0/0`. FastAPI Cloud has no fixed outbound IP. Your database user and password still protect the database.
2. **Backblaze B2:** a *private* bucket, plus an application key restricted to that bucket. You'll need the bucket name, endpoint, region, keyID and applicationKey.
3. **Qdrant Cloud:** create the free cluster and copy its URL and API key. Verito creates its collection (`verito_evidence_hybrid_gemini768`) by itself.
4. **Gemini:** one key from https://aistudio.google.com/apikey covers both vision and embeddings.

## 2. Backend → FastAPI Cloud

Deploy from a **fresh clone**, so local folders (`venv/`, `uploads/`, `.env`) are never uploaded:

```bash
git clone <your repo> verito-deploy
cd verito-deploy/backend
pip install "fastapi[standard]"
fastapi login            # opens the browser
fastapi deploy           # reads pyproject.toml → entrypoint app.main:app, dependencies, Python version
```

Then set the environment variables. Every key in `verito_backend/.env.example` is listed; use `--secret` for credentials:

```bash
fastapi cloud env set --secret MONGODB_URI "mongodb+srv://…"
fastapi cloud env set --secret JWT_SECRET "<64-byte hex>"
fastapi cloud env set --secret GROQ_API_KEY "gsk_…"
fastapi cloud env set --secret GROQ_CHATBOT_API_KEY "gsk_…"   # home-page assistant; analysis falls back to it
fastapi cloud env set --secret GEMINI_API_KEY "…"
fastapi cloud env set --secret QDRANT_URL "https://….cloud.qdrant.io"
fastapi cloud env set --secret QDRANT_API_KEY "…"
fastapi cloud env set --secret FIREBASE_PROJECT_ID "…"
fastapi cloud env set --secret FIREBASE_CLIENT_EMAIL "…"
fastapi cloud env set --secret FIREBASE_PRIVATE_KEY "-----BEGIN PRIVATE KEY-----\n…"
fastapi cloud env set ENVIRONMENT "production"   # hides /docs; refuses unsafe settings at start-up
fastapi cloud env set STORAGE_BACKEND "s3"
fastapi cloud env set S3_ENDPOINT "https://s3.us-west-004.backblazeb2.com"
fastapi cloud env set S3_REGION "us-west-004"
fastapi cloud env set S3_BUCKET "<your bucket name>"
fastapi cloud env set --secret S3_ACCESS_KEY_ID "<keyID>"
fastapi cloud env set --secret S3_SECRET_ACCESS_KEY "<applicationKey>"
fastapi cloud env set FRONTEND_URL "https://<your-app>.vercel.app"
fastapi cloud env set CORS_ORIGIN_REGEX "https://<your-app>-.*\.vercel\.app"
fastapi cloud env set SAMPLE_CASE_ID "<id printed by publish_sample_case>"
fastapi cloud env set UNLIMITED_EMAILS "<your sign-in email>"     # no daily limits for you
fastapi cloud env set SENTRY_DSN "https://…ingest.sentry.io/…"    # optional crash reports (see below)
fastapi cloud env set --secret BREVO_API_KEY "xkeysib-…"          # account emails (see below)
fastapi cloud env set BREVO_SENDER_EMAIL "no-reply@<your-domain>"
fastapi deploy           # env changes apply on the next deployment
```

Check: `https://<your-api>.fastapicloud.dev/health` should return `"storage": "s3"` and `"sample_case": true`.

**Sample case.** The "Try a sample case" button copies a finished case into the visitor's account. Publish one once, from any finished case. The template's files go to the bucket, so the deployed server can read them:

```bash
python -m scripts.publish_sample_case <investigation_id>    # prints SAMPLE_CASE_ID=inv_…
```

Re-publishing keeps the previous template while any user's sample copy still reads its files.

## 3. Frontend → Vercel

1. Import the repository in Vercel and set **Root Directory** to `verito_frontend`. The framework preset is detected automatically: Nitro writes `.vercel/output`.
2. Add these environment variables (Production and Preview):
   - `VITE_API_BASE_URL` = `https://<your-api>.fastapicloud.dev/api`
   - `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`
   - optional: `VITE_SENTRY_DSN` (crash reports, see below), `VITE_CONTACT_EMAIL` (shown on the privacy page)
3. Deploy.
4. In **Firebase → Authentication → Settings → Authorized domains**, add `<your-app>.vercel.app`. Google sign-in needs this.

Uploads go straight from the browser to the API, never through Vercel, so Vercel's 4.5 MB request limit does not apply.

**Security headers.** Defined once in `verito_frontend/src/lib/security-headers.ts`. Every page gets a
Content-Security-Policy with a fresh nonce per request, so only the app's own scripts run, and the
browser may only connect to the API, Google sign-in, Google Fonts and (if set) Sentry. The API and
Sentry addresses come from `VITE_API_BASE_URL` and `VITE_SENTRY_DSN`, so a new API address needs a
redeploy. If a new service is added later, add its origin there, or the browser will block it.

### Crash reports (optional, Sentry)

Create a free Sentry account with two projects, **FastAPI** and **React**, and set their DSNs as
`SENTRY_DSN` (API) and `VITE_SENTRY_DSN` (Vercel). Without them nothing is loaded or sent.
Reports carry the error and where it happened, never case data: no user details, cookies, headers,
request bodies, query strings, AI prompts, stack-frame variables or console output, and share-link
tokens are masked (`verito_backend/app/core/monitoring.py`, `verito_frontend/src/lib/error-reporting.ts`).

### Emails (Brevo)

Verito sends six emails, all in one dark, responsive Verito layout with a plain-text copy
(`verito_backend/app/emails/templates.py`):

| Email | When |
|---|---|
| Welcome to Verito | an account is created (email or Google) |
| Reset your Verito password | someone asks on `/reset-password`; the link works once and expires after `PASSWORD_RESET_MINUTES` (30) |
| Your Verito password was changed | after a reset, a change in Profile, or a first password added to a Google account |
| Your Verito account has been deleted | after Profile → Delete account |
| Your report is ready | an investigation finishes; users can turn it off in Profile → Notifications |
| Verito monitor alerts | keep-alive or backup failures, to `ALERT_EMAIL` (sections 5 and 6) |

Setup:

1. In Brevo → **Senders, domains & dedicated IPs**, verify the address in `BREVO_SENDER_EMAIL`.
   Better: authenticate your own domain (add Brevo's SPF, DKIM and DMARC records), so the emails are
   not marked as spam. A free mailbox address (Gmail and similar) as the sender often is.
2. In Brevo → **Transactional** → **Settings**, turn off click tracking, so links in emails (the
   reset link included) are not rewritten through a tracking domain.
3. Set `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` on the API (above) and make sure `FRONTEND_URL`'s first
   address is the live site: every link in an email points there.

Without a key nothing is sent and a production server logs a warning at start-up. Sending happens in
the background: a Brevo failure is logged (address masked) and never fails the request. Free Brevo
plans allow 300 emails a day.

## 4. What free plans mean in practice

- **Cold start.** The API scales to zero when idle. The landing and sign-in pages ping `/health` to wake it while the visitor reads, so the first request may still take a few seconds.
- **Long runs.** If the server stops in the middle of a run, the Investigation tab shows **Resume**. Files already read and AI answers already received are reused.
- **AI quotas.** One run is capped at `RUN_TOKEN_BUDGET` (150k tokens). When the budget runs low, the orchestrator skips the optional agents and says so. Gemini vision falls back to the models in `GEMINI_FALLBACK_MODELS` when one is overloaded.
- **Fair use.** Every visitor shares your free Groq and Gemini quotas, so each account gets `MAX_RUNS_PER_DAY` investigation runs (3) and `MAX_QUESTIONS_PER_DAY` Ask Verito questions (40) in any 24 hours. The UI shows what is left and when more becomes available. Accounts in `UNLIMITED_EMAILS` are exempt. Set a limit to 0 to switch it off.
- **Storage.** Each case is limited to `MAX_CASE_UPLOAD_MB` (50 MB, 20 MB per file) and each account to `MAX_USER_STORAGE_MB` (200 MB), to protect the 10 GB B2 allowance. Sample-case files are stored once and don't count.
- **Sign-in protection.** After 8 wrong passwords for one email in 15 minutes, sign-in for that email pauses until the window passes (also 30 failures per address, 5 sign-ups per address per hour, and 3 reset emails per account per hour). See `app/services/throttle.py`.
- **Shared links.** Read-only report links expire after at most `SHARE_MAX_DAYS` (30) days, and MongoDB removes them automatically.
- Vercel Hobby is for non-commercial use. A portfolio project qualifies.

## 5. Keep the free services alive (GitHub Actions)

A free Qdrant cluster is **suspended after 7 days without use and deleted after 4 weeks**. The workflow
`.github/workflows/keepalive.yml` runs `verito_backend/scripts/keepalive.py` to prevent that:

| Check | Schedule | What it does |
|---|---|---|
| Qdrant | every 3 days | lists the collections and reads one point's ID |
| Backend + MongoDB | 1st and 15th of each month | calls `/health` (waking the API); pings MongoDB and lists collection names |

Every check **only reads**: nothing is written to any service, and nothing it receives is kept or shown.
A service whose secrets are not set yet is skipped, not failed.

**Alerts (Brevo).** One email per run when a check fails, so you can resume a suspended cluster from the
Qdrant console before it is deleted. GitHub pauses scheduled workflows in public repositories after
60 days without commits: the workflow re-enables itself on every run, and from day 50 without a commit the
email also reminds you to make one. If it is ever paused anyway: GitHub → **Actions** → **Keep services
alive** → **Enable workflow** (then **Run workflow**).

**Setup.** In GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**, add:

| Secret | Value |
|---|---|
| `QDRANT_URL` | the cluster URL, e.g. `https://….cloud.qdrant.io` |
| `QDRANT_API_KEY` | a Qdrant API key (a read-only key is enough) |
| `MONGODB_URI` | the Atlas connection string |
| `BACKEND_URL` | `https://<your-api>.fastapicloud.dev` (add it once the API is deployed) |
| `BREVO_API_KEY` | your Brevo API key |
| `ALERT_EMAIL` | where alerts go; must be a verified Brevo sender unless you also set `BREVO_SENDER_EMAIL` |

Then **Actions** → **Keep services alive** → **Run workflow** → `all` once, and check that every line
reads `OK`. Locally: `cd verito_backend && python -m scripts.keepalive all` (reads `verito_backend/.env`); `python -m scripts.keepalive --test-email` sends one test alert to check the Brevo setup.

## 6. Weekly database backups (GitHub Actions)

`.github/workflows/backup.yml` runs `verito_backend/scripts/backup_db.py` every Sunday. It exports the
MongoDB database (every collection except the `llm_cache` and `usage_events` caches) into one
compressed file under `backups/mongodb/` in your **private** storage bucket and keeps the newest 8
(about two months). Old backups are deleted with every stored version, so B2 stops charging for them.
An empty export never replaces older backups, and a failed backup emails you through Brevo.
The keep-alive workflow keeps this one enabled through GitHub's 60-day pause.

**Setup.** Add these repository secrets next to the ones in section 5 (the same values as the API's
`S3_*` settings):

| Secret | Value |
|---|---|
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | the bucket, e.g. `https://s3.us-west-004.backblazeb2.com`, `us-west-004` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | the application key (it needs read, write and delete on the bucket) |
| `MONGODB_DATABASE` | only if the database is not called `verito` |

`MONGODB_URI`, `BREVO_API_KEY` and `ALERT_EMAIL` are shared with section 5. Then **Actions** →
**Back up the database** → **Run workflow** once and check the log ends with `Backup: saved …`.

**Restore.** Restoring never touches the live database; it fills a new, empty one:

```bash
cd verito_backend
python -m scripts.backup_db list                                         # newest first
python -m scripts.backup_db restore backups/mongodb/verito-<time>.jsonl.gz --into verito_restored --yes
```

Check the restored data in Atlas, then set `MONGODB_DATABASE=verito_restored` on the API and redeploy;
the app recreates its indexes when it starts. Evidence files are not part of the backup: they stay in
the bucket under their own keys.
