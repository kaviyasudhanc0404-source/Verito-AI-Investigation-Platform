# Deploying Verito

Verito runs entirely on free plans. This guide takes a fresh clone to a live site.

| Part | Service (free plan) | Limit that matters |
|---|---|---|
| Frontend | Vercel Hobby | non-commercial use |
| Backend | FastAPI Cloud Hobby | 0.1 CPU · 500 MiB · scales to zero |
| Database | MongoDB Atlas M0 | 512 MB |
| Vector search | Qdrant Cloud | 1 GB · suspended after 7 idle days |
| Evidence files & backups | Backblaze B2 | 10 GB |
| AI | Groq (LLM, Whisper) · Gemini (vision, embeddings) | shared rate limits |
| Sign-in | Firebase Auth (Spark) | — |
| Email | Brevo | 300 emails / day |

The backend peaks at about **200 MiB** on a 29-file case, so it fits the 500 MiB plan.

---

## 1. Prepare the services

1. **MongoDB Atlas.** Under Network Access, allow `0.0.0.0/0`: FastAPI Cloud has no fixed outbound IP, and the database user still protects the data.
2. **Backblaze B2.** Create a **private** bucket and an application key limited to it, with read, write and delete access.
3. **Qdrant Cloud.** Create the free cluster and copy its URL and API key. Verito creates its collection itself.
4. **Gemini.** One key from [Google AI Studio](https://aistudio.google.com/apikey) covers both vision and embeddings.
5. **Firebase.** Create a web app (for the frontend config) and a service account (for the backend).

## 2. Backend → FastAPI Cloud

Deploy from a **fresh clone**, so local folders (`venv/`, `uploads/`, `.env`) are never uploaded:

```bash
git clone <your-repo-url> verito-deploy
cd verito-deploy/verito_backend
pip install "fastapi[standard]"
fastapi login
fastapi deploy                       # reads pyproject.toml: entry point, dependencies, Python version
```

Set each variable with `fastapi cloud env set NAME "value"`. Add `--secret` for the ones marked 🔒. Then run `fastapi deploy` again so the changes apply.

| Variable | Value |
|---|---|
| `ENVIRONMENT` | `production`: hides `/docs` and refuses unsafe settings at start-up |
| `MONGODB_URI` 🔒 | Atlas connection string |
| `JWT_SECRET` 🔒 | a random 64-byte hex string |
| `GROQ_API_KEY` 🔒 · `GROQ_CHATBOT_API_KEY` 🔒 | analysis key · home-page assistant key |
| `GEMINI_API_KEY` 🔒 | vision and embeddings |
| `QDRANT_URL` · `QDRANT_API_KEY` 🔒 | the cluster |
| `FIREBASE_PROJECT_ID` · `FIREBASE_CLIENT_EMAIL` · `FIREBASE_PRIVATE_KEY` 🔒 | the service account |
| `STORAGE_BACKEND` | `s3` |
| `S3_ENDPOINT` · `S3_REGION` · `S3_BUCKET` | e.g. `https://s3.us-west-004.backblazeb2.com` · `us-west-004` · bucket name |
| `S3_ACCESS_KEY_ID` 🔒 · `S3_SECRET_ACCESS_KEY` 🔒 | the B2 application key |
| `FRONTEND_URL` | `https://<your-app>.vercel.app`; every email link points here |
| `CORS_ORIGIN_REGEX` | `https://<your-app>-.*\.vercel\.app` (preview deployments) |
| `BREVO_API_KEY` 🔒 · `BREVO_SENDER_EMAIL` | transactional email (step 4) |
| *optional* `SAMPLE_CASE_ID` | the one-click demo case (below) |
| *optional* `UNLIMITED_EMAILS` | accounts exempt from the daily limits |
| *optional* `SENTRY_DSN` | crash reports; personal and case data are stripped |

Every other setting (limits, models, token budget) has a sensible default; see [`verito_backend/.env.example`](verito_backend/.env.example).

**Check:** `https://<your-api>.fastapicloud.dev/health` returns `"storage": "s3"`.

**Demo case.** The **Open the demo** button copies a finished case into the visitor's account. Publish it once from any finished case, set the printed `SAMPLE_CASE_ID`, and redeploy:

```bash
python -m scripts.publish_sample_case <investigation_id>
```

## 3. Frontend → Vercel

1. Import the repository and set **Root Directory** to `verito_frontend`. Vercel detects the framework itself.
2. Add these environment variables for Production and Preview:
   - `VITE_API_BASE_URL` = `https://<your-api>.fastapicloud.dev/api`
   - `VITE_FIREBASE_API_KEY`, `_AUTH_DOMAIN`, `_PROJECT_ID`, `_STORAGE_BUCKET`, `_MESSAGING_SENDER_ID`, `_APP_ID`
   - optional: `VITE_SENTRY_DSN`, `VITE_CONTACT_EMAIL` (shown on the privacy page)
3. Deploy.
4. In **Firebase → Authentication → Settings → Authorized domains**, add `<your-app>.vercel.app`. Google sign-in needs it.

> Uploads go straight from the browser to the API, so Vercel's 4.5 MB request limit does not apply.
> The Content-Security-Policy lives in [`src/lib/security-headers.ts`](verito_frontend/src/lib/security-headers.ts). Add the origin there if you connect a new service, or the browser will block it.

## 4. Emails → Brevo

Verito sends six branded emails: welcome, password reset, password changed, account deleted, report ready, and maintenance alerts.

1. **Senders, domains & dedicated IPs:** verify the `BREVO_SENDER_EMAIL` address. Authenticating your own domain (SPF, DKIM, DMARC) keeps the emails out of spam.
2. **Transactional → Settings:** turn off click tracking, so reset links are not rewritten.
3. Set `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` on the backend (step 2).

A failed email is logged and never fails the request.

## 5. Automation → GitHub Actions

| Workflow | When | What it does |
|---|---|---|
| **CI** (`ci.yml`) | every push | backend tests · frontend type check, lint and build |
| **Keep services alive** (`keepalive.yml`) | Qdrant every 3 days · API and MongoDB on the 1st and 15th | read-only pings so free services never suspend; re-enables the scheduled workflows |
| **Back up the database** (`backup.yml`) | Sundays | compressed MongoDB export to `backups/mongodb/` in the bucket; keeps the newest 8 |

A failed check or backup sends an email to `ALERT_EMAIL`.

Add these in **Settings → Secrets and variables → Actions**:

| Secret | Used by |
|---|---|
| `MONGODB_URI` | keep-alive · backup |
| `QDRANT_URL` · `QDRANT_API_KEY` (a read-only key is enough) | keep-alive |
| `BACKEND_URL` (`https://<your-api>.fastapicloud.dev`) | keep-alive |
| `S3_ENDPOINT` · `S3_REGION` · `S3_BUCKET` · `S3_ACCESS_KEY_ID` · `S3_SECRET_ACCESS_KEY` | backup |
| `BREVO_API_KEY` · `ALERT_EMAIL` | alerts |
| *optional* `BREVO_SENDER_EMAIL` · `MONGODB_DATABASE` | alerts · backup (only if the database is not named `verito`) |

Then run **Keep services alive** (choose `all`) and **Back up the database** once from the Actions tab, and check that both are green.

## 6. Restore a backup

A restore never touches the live database; it fills a new, empty one:

```bash
cd verito_backend
python -m scripts.backup_db list
python -m scripts.backup_db restore backups/mongodb/verito-<time>.jsonl.gz --into verito_restored --yes
```

Check the data in Atlas, set `MONGODB_DATABASE=verito_restored` on the backend, and redeploy. Evidence files are not in the backup; they stay in the bucket.

## Running on free plans

| Situation | What Verito does |
|---|---|
| **Cold start** | The landing and sign-in pages ping `/health` to wake the API while the visitor reads. |
| **Server stops mid-run** | The case shows **Resume**. Files already read and AI answers already received are reused. |
| **AI budget runs low** | Each run is capped at `RUN_TOKEN_BUDGET` (150k). The orchestrator skips optional agents and says why. |
| **Gemini overloaded** | Vision falls back to the models in `GEMINI_FALLBACK_MODELS`. |
| **Shared quotas** | Each account gets 3 runs and 40 questions a day, 20 MB per file, 50 MB per case, 200 MB in total. |
| **Brute force** | Sign-in pauses after 8 failures per email (30 per IP) in 15 minutes; see `app/services/throttle.py`. |
