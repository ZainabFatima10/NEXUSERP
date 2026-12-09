# n8n on Render (free)

Runs the repo's n8n workflows (`blockchain-module-main/n8n-workflows/`) as a
free Render web service. No card, no billing account.

How it fits together:

```
backend --(webhook + X-Webhook-Secret)--> n8n on Render --(HTTPS)--> Gmail relay (Apps Script) --> inbox
                                            |
                                            +-- workflows, credentials, run history: Neon, schema "n8n"
```

- **Why the Gmail relay:** Render's free tier blocks outbound SMTP, so n8n
  can't use its SMTP node there. At build time, `to-relay.mjs` swaps each
  workflow's Send Email node for an HTTPS call to `mail-relay.gs`, a short
  Google Apps Script that sends the email from your Gmail account. The
  workflow files in the repo keep their SMTP node for local Docker use.
- **Why Neon:** Render wipes the disk on every restart. n8n stores
  everything in the same Neon database as the backend, in its own `n8n`
  schema (migration 023 creates it).
- **On every boot,** `start.sh` re-imports the workflows and the webhook
  secret from the repo and activates every workflow. Nothing has to be
  clicked inside n8n.
- **Keeping it awake:** a free Render service sleeps after 15 idle minutes.
  While the backend runs, it pings n8n's `/healthz` every 10 minutes
  (`n8n_service.keep_n8n_awake`). A webhook also waits up to 60 s, enough
  for a cold start. If n8n fails, the backend sends the email itself.

The values for steps 2 and 3 are in `n8n-setup/render-n8n.env` and
`n8n-setup/mail-relay.gs`, next to the repo folder (never committed).

## 1. Gmail relay (5 minutes)

1. Sign in to the Gmail account the emails should come from, and open
   <https://script.google.com> > **New project**.
2. Delete what's in the editor, paste all of `n8n-setup/mail-relay.gs`
   (its `KEY` is already filled in) and press **Save**.
3. **Deploy > New deployment**. Click the gear next to "Select type" and
   pick **Web app**. Set **Execute as: Me** and **Who has access: Anyone**,
   then click **Deploy**.
4. Google asks for permission. Choose your account, click **Advanced** >
   **Go to (project name)**, then **Allow**. This is your own script.
5. Copy the **Web app URL** (it ends in `/exec`) into `MAIL_RELAY_URL` in
   `render-n8n.env`. Opening that URL in a browser should show
   `{"ok":true,"service":"nexus-mail-relay"}`.

If you edit the script later, publish it with **Deploy > Manage
deployments > Edit > Version: New version**. That keeps the same URL.

## 2. The n8n service on Render (10 minutes)

Render gives each workspace 750 free hours a month, and the backend already
uses most of them. Create n8n in its own workspace (workspace menu, top left
> **New Workspace**), or under a second Render account.

1. **New > Web Service > Public Git Repository**, and paste
   `https://github.com/ZainabFatima10/NEXUSERP`.
2. Fill in:
   - **Name:** `nexus-n8n`
   - **Region:** Singapore
   - **Language:** Docker
   - **Branch:** `main`
   - **Root Directory:** leave empty
   - **Dockerfile Path:** `deploy/n8n-render/Dockerfile`
   - **Instance type:** Free
3. Under **Environment Variables**, add the five lines of
   `render-n8n.env`: `DATABASE_URL`, `N8N_ENCRYPTION_KEY`,
   `N8N_WEBHOOK_SECRET`, `MAIL_RELAY_KEY` and `MAIL_RELAY_URL`.
   **Never change `N8N_ENCRYPTION_KEY`** after the first deploy.
4. Open **Advanced** and set **Health Check Path** to `/healthz`.
5. Click **Deploy Web Service**. The first build takes about 5 minutes. The
   log should end with `Editor is now accessible via` and show each workflow
   activated.
6. Open the service URL (e.g. `https://nexus-n8n.onrender.com`) **straight
   away** and create the n8n owner account. Until you do, whoever opens the
   URL first can create it. Under **Workflows** you should see the 7
   NEXUS ERP workflows, all active.

## 3. Point the backend at n8n

Render > the backend service (`nexus-erp-api`) > **Environment**. Add:

| Key | Value |
|---|---|
| `N8N_BASE_URL` | the n8n service URL from step 2, no trailing `/` |
| `N8N_WEBHOOK_SECRET` | the same value as on the n8n service |

Then **Save, rebuild and deploy**. Every workflow URL comes from
`N8N_BASE_URL` (`{N8N_BASE_URL}/webhook/<path>`), so there's nothing else
to set. Both lines are also in `render-backend.env`.

## Check it

- Place a vendor order, or use **Resend vendor request** on an open order.
  The email arrives within a minute.
- In n8n, **Overview > Executions** lists every run. A red run shows which
  step failed:
  - `Mail relay refused: wrong key` means `MAIL_RELAY_KEY` on Render and
    `KEY` in the script don't match.
  - An HTML page instead of `{"ok":...}` means the script wasn't deployed
    with **Who has access: Anyone**.
- A free Gmail account sends to at most 100 recipients a day through Apps
  Script. Every vendor email goes to one inbox (`VENDOR_EMAIL_OVERRIDE`),
  so that is plenty for testing.

## Updating

Change a workflow in `blockchain-module-main/n8n-workflows/`, push, then
**Manual Deploy > Deploy latest commit** on `nexus-n8n`. The new version is
imported and activated at boot.
