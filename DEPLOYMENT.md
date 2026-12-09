# Deployment (free tier) and CI/CD

| Part | Where | Free tier limits |
|---|---|---|
| Database | **Neon** Postgres (pgvector included) | 0.5 GB storage, auto-suspends when idle, never expires |
| Backend (FastAPI) | **Render** web service, Docker | 512 MB RAM, **sleeps after 15 min idle** (first request then takes ~1 min) |
| Frontend (React) | **Render** static site | Never sleeps, global CDN |

No card is needed for any of them. Render's own free Postgres was not used because it is deleted after 30 days.

## How the pipeline works

```
push to main
  └─ GitHub Actions: .github/workflows/ci.yml
       ├─ frontend   (tsc + build)        ┐
       ├─ contracts  (hardhat test)       ├─ all must pass
       ├─ backend    (pytest + smoke)     ┘
       ├─ audit      (advisory, doesn't block)
       └─ deploy     → Render deploy hooks (pinned to the tested commit)
                     → waits until https://<api>/health reports that commit
       └─ notify     → email if anything failed, deploy included
```

- Pushes to other branches run CI only and never deploy.
- The daily scheduled run never deploys.
- Render's own auto-deploy is turned off in `render.yaml`, so code that fails CI never reaches production.
- A manual deploy: **Actions → CI → Run workflow** on `main`.

## One-time setup (about 20 minutes)

### 1. Database: Neon

**Already done.** The repo is linked to the Neon project `divine-dream-43904612` (branch `production`, AWS Singapore) via `neon init`. The connection strings are in `.env.local` at the repo root, which is gitignored and stays on your machine.

- For Render's `DATABASE_URL`, use the value of **`DATABASE_URL`** from `.env.local` (the pooled connection, tested with the full app). Copy it from the file. Never paste it into chat or commit it.
- The backend's local `ai-module/.env` deliberately does **not** use Neon, so local dev stays on your local Postgres.
- From scratch on a new machine: `npm i -g neon@latest`, `neon login`, then `neon env pull` in the repo root.

The app creates every table itself on first boot (migrations 001–019, including the `vector` extension).

**Optional, to start with your existing data:**
`psql "<connection string>" -f nexus_erp_backup_2026-12-08.sql` before the first deploy.

### 2. Generate the secrets

Run these locally and keep the output somewhere safe. **Never change the two Fernet keys afterwards**: data encrypted with them becomes unreadable.

```bash
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"   # WALLET_ENCRYPTION_KEY
python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"   # VENDOR_PAYOUT_ENCRYPTION_KEY
python -c "import secrets; print(secrets.token_urlsafe(18))"                              # SEED_ACCOUNT_PASSWORD
```

### 3. Backend and frontend: Render

1. Sign up at https://render.com with GitHub and give it access to the `NEXUSERP` repo.
2. **New → Blueprint** → select the repo. Render reads `render.yaml` and proposes two services: `nexus-erp-api` and `nexus-erp`.
3. Fill in the values it asks for:

| Variable | Value |
|---|---|
| `DATABASE_URL` | The Neon connection string from step 1 |
| `SEED_ACCOUNT_PASSWORD` | From step 2. This becomes the password of `admin@`, `cr@` and `procurement@nexus.pk` |
| `WALLET_ENCRYPTION_KEY`, `VENDOR_PAYOUT_ENCRYPTION_KEY` | From step 2 |
| `BASE_URL` | `https://nexus-erp-api.onrender.com` |
| `FRONTEND_URL` | `https://nexus-erp.onrender.com` |
| `VITE_API_URL` | `https://nexus-erp-api.onrender.com` (no trailing slash) |
| `GEMINI_API_KEY`, `OPENWEATHER_API_KEY` | Optional. Blank means VEMA uses the keyword classifier and voice is text-only, and the outage model uses default weather |
| `N8N_BASE_URL`, `N8N_WEBHOOK_SECRET` | The n8n service from `deploy/n8n-render/` (free Render service, mails through a Gmail Apps Script relay). Every workflow URL comes from `N8N_BASE_URL`. Blank means emails only go to the log. `SMTP_*` doesn't help here: Render's free tier blocks outgoing SMTP |

   If Render gives a service a different URL (for example a name with a suffix, when the name is taken), use the real URLs from the dashboard. Then redeploy the static site, because `VITE_API_URL` is baked in at build time.

4. **Apply**. The first build takes about 5 minutes. Then check `https://nexus-erp-api.onrender.com/health`: it should show `"db_connected": true`.

### 4. Connect GitHub Actions to Render

1. In Render, for **each** service: **Settings → Deploy Hook** → copy the URL.
2. In GitHub, go to **Settings → Secrets and variables → Actions**.

   **Secrets** tab:

| Secret | Value |
|---|---|
| `RENDER_BACKEND_DEPLOY_HOOK` | Deploy hook of `nexus-erp-api` |
| `RENDER_FRONTEND_DEPLOY_HOOK` | Deploy hook of `nexus-erp` |

   **Variables** tab:

| Variable | Value |
|---|---|
| `BACKEND_URL` | `https://nexus-erp-api.onrender.com` |
| `FRONTEND_URL` | `https://nexus-erp.onrender.com` |

Without the two hook secrets the deploy job prints a warning and skips; CI still passes. Without `BACKEND_URL` it deploys but doesn't wait to verify.

To test it, push any commit to `main` and watch **Actions**. The `deploy` job ends with `Live: ... is running <sha>`.

## What does not run in this free setup

Each of these falls back to its dev mode (see `CLAUDE.md`), so the app still works without them:

- **n8n** runs as its own free Render service, built from `deploy/n8n-render/Dockerfile` (see its README). It keeps its data in Neon and sends mail through a Gmail Apps Script relay, since Render blocks SMTP. Put it in a separate Render workspace so it gets its own 750 free hours. Then add `N8N_BASE_URL` and `N8N_WEBHOOK_SECRET` to the backend. Without them, emails only go to the log.
- **Hardhat chain**: `CHAIN_RPC_URL` is unset, so ShipmentEscrow calls are logged, not sent. A Sepolia RPC from a free provider can be added later (see `SHIPMENT_ESCROW.md`).
- **Voice STT/TTS**: the whisper and kokoro packages are not installed (too big for 512 MB). Speech-to-text uses Gemini instead (with a model fallback), and the portal falls back to the browser's speech recognition.
- **XGBoost `.pkl` models** are gitignored. The Docker image trains them at build time.
- **Scheduled reminders** (APScheduler) only run while the backend is awake. On the free tier it sleeps after 15 idle minutes, so reminders fire late, at the next wake-up.

## Troubleshooting

| Symptom | Cause |
|---|---|
| Frontend loads but every request fails | `VITE_API_URL` wrong or missing. Fix it and redeploy the static site |
| `db_connected: false` | `DATABASE_URL` wrong, or missing `?sslmode=require` |
| `deploy` job times out | Read the backend's deploy log in Render. Usually a failed build or a crash on boot |
| First page load very slow | The backend was asleep. Normal on the free tier |
| Login fails with `nexus2026` | Expected in production: use `SEED_ACCOUNT_PASSWORD` |
