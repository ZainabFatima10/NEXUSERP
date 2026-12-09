# CI

`.github/workflows/ci.yml` runs on every push to any branch, every day at 10:00 Pakistan time (05:00 UTC), and on demand from the Actions tab.

The daily run only happens from the default branch (`main`): GitHub ignores schedules in workflow files on other branches. It tests whatever is on `main` at that time, and can start a few minutes late.

## What it checks

| Job | Critical | What it runs |
|---|---|---|
| `frontend` | Yes | `npx tsc --noEmit`, then `npm run build` |
| `contracts` | Yes | `npx hardhat test` (ShipmentEscrow) |
| `backend` | Yes | Compile check of every `.py` file, boots the API against a fresh Postgres (all migrations), `pytest tests`, then `.github/scripts/smoke_test.py` |
| `audit` | No | `npm audit` of the frontend's production dependencies, high severity and above |
| `deploy` | Yes | Only on `main` (push or manual run), after the three critical jobs pass: triggers the Render deploy hooks, then waits (up to 50 minutes, Render's free builds are slow) until the live `/health` reports the new commit. Setup is in `DEPLOYMENT.md` |

The smoke test logs in as the three seeded accounts, checks that a wrong password and a missing token are
rejected, reads five protected endpoints as admin, and checks one role restriction. It is read-only apart
from the login calls.

The CI database is a throwaway container. No SMTP, n8n, LLM or chain settings are given to the backend in
CI, so it sends no email and makes no external calls.

## Failure emails

Sent by `.github/scripts/notify.py`, only when a job fails.

| What failed | Who gets the email |
|---|---|
| Only `audit` | The project mailbox (`MAIL_USERNAME`) |
| `frontend`, `contracts`, `backend` or `deploy` | The project mailbox and `CRITICAL_EMAIL`, subject starts with `[CRITICAL]` |

A run cancelled by a newer push sends nothing.

## One-time setup

In the GitHub repo: **Settings → Secrets and variables → Actions → New repository secret**. Add three:

| Secret | Value |
|---|---|
| `MAIL_USERNAME` | The project Gmail address. Emails are sent from it and to it. |
| `MAIL_PASSWORD` | A Gmail **App Password** for that account (16 characters), not the normal password. Create one at https://myaccount.google.com/apppasswords — the account needs 2-Step Verification turned on first. |
| `CRITICAL_EMAIL` | The address that should also receive critical failures. |

Until `MAIL_USERNAME` and `MAIL_PASSWORD` exist, CI still runs; the notify step prints a warning and sends nothing.

To change which jobs count as critical, move the job between `CRITICAL_RESULTS` and `OTHER_RESULTS` in the
`notify` job of `ci.yml`.
