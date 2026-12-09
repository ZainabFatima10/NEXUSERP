# Always-on n8n on Google Cloud (free tier)

Runs the NEXUS ERP n8n workflows 24/7 on a Google Cloud **e2-micro** VM
(Always Free tier), so the deployed backend on Render can send every email:
vendor orders, reorders, contracts, shipment links, payouts, onboarding and
customer/staff notifications. n8n sends through Gmail SMTP from Google's
network, which avoids Render's free-tier block on outgoing SMTP.

`setup.sh` installs Docker, n8n and Caddy (automatic HTTPS on a free
`n8n-<ip>.sslip.io` address), imports both credentials and all 7 workflows
from `blockchain-module-main/n8n-workflows/`, sends a test email, and
prints the values to paste into Render.

## 1. Create the VM (about 10 minutes)

1. Go to <https://console.cloud.google.com>, create a project (e.g.
   `nexus-n8n`) and set up billing. Google asks for a card to verify
   you; the e2-micro below stays within the Always Free tier.
2. **Compute Engine → VM instances → Create instance** (enable the
   Compute Engine API if asked):
   - **Name:** `nexus-n8n`
   - **Region:** `us-central1`, `us-west1` or `us-east1` (only these are free)
   - **Machine type:** E2 → **e2-micro**
   - **Boot disk → Change:** Debian GNU/Linux 12, disk type
     **Standard persistent disk**, 30 GB (Balanced/SSD disks are not free)
   - **Firewall:** tick **Allow HTTP traffic** and **Allow HTTPS traffic**
   - **Networking → network interface → External IPv4 address:**
     **Reserve static external IP address** (otherwise the address, and
     with it the n8n URL, changes whenever the VM restarts)
   - **Create**
3. Recommended: **Billing → Budgets & alerts → Create budget** of 1 USD
   with email alerts, so any unexpected charge is caught immediately.

## 2. Create a Gmail App Password

The sending Gmail account needs 2-Step Verification on, then an App
Password from <https://myaccount.google.com/apppasswords> (16 letters).
Use the same Gmail account as in `ai-module/.env` (`SMTP_USER`).

## 3. Run the setup script on the VM

In the VM list, click **SSH** next to `nexus-n8n`, then:

```bash
curl -fsSL https://raw.githubusercontent.com/ZainabFatima10/NEXUSERP/main/deploy/n8n-gcp/setup.sh -o setup.sh
sudo bash setup.sh
```

It asks for the Gmail address and the App Password, takes about 5 minutes,
and ends with a block of `N8N_...` lines.

## 4. Add the printed values to Render

Render → backend service → **Environment** → add each printed
`N8N_...` line as a variable → **Save, rebuild, and deploy**.

## Later

- **Editor:** `https://n8n-<ip>.sslip.io`. The browser asks for user `admin`
  and the password the script printed. All secrets are in
  `/opt/nexus-n8n/secrets.env` on the VM (`sudo cat` it).
- **Update workflows or the Gmail password:** re-run `sudo bash setup.sh`.
  It keeps the same secrets and URL, so Render needs no changes.
- **Logs:** `cd /opt/nexus-n8n && sudo docker compose logs -f n8n`
- The containers restart automatically after a VM reboot.
