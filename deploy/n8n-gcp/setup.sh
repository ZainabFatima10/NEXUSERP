#!/usr/bin/env bash
# NEXUS ERP — always-on n8n on a Google Cloud e2-micro VM (Always Free tier).
#
# Run on the VM (Debian 12), from its SSH window:
#   curl -fsSL https://raw.githubusercontent.com/ZainabFatima10/NEXUSERP/main/deploy/n8n-gcp/setup.sh -o setup.sh
#   sudo bash setup.sh
#
# Installs Docker, n8n and Caddy (automatic HTTPS on a free sslip.io name),
# imports the SMTP + webhook-secret credentials and all 7 NEXUS workflows,
# activates them, sends a test email, and prints the values to paste into
# Render. Safe to re-run: secrets are kept, workflows are re-imported.
set -euo pipefail

REPO_RAW="https://raw.githubusercontent.com/ZainabFatima10/NEXUSERP/main/blockchain-module-main/n8n-workflows"
WORKFLOWS=(vendor-reorder-email vendor-contract-confirmation vendor-order-email
           vendor-order-shipment-link vendor-order-payment-released vendor-order-status-checkin send-email)
DIR=/opt/nexus-n8n

[[ $EUID -eq 0 ]] || { echo "Run with sudo: sudo bash setup.sh"; exit 1; }
step() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

mkdir -p "$DIR"
cd "$DIR"
# Secrets from an earlier run (kept so re-running never breaks Render's config).
[[ -f secrets.env ]] && source secrets.env

# ── Gmail account n8n sends from ───────────────────────────────────────────
if [[ -z "${SMTP_USER:-}" ]]; then
  read -rp "Gmail address the emails are sent from: " SMTP_USER
fi
echo "Gmail App Password for $SMTP_USER (16 letters from myaccount.google.com/apppasswords,"
read -rsp "NOT your normal Gmail password; leave empty to keep the saved one): " SMTP_PASSWORD_IN; echo
SMTP_PASSWORD_IN=${SMTP_PASSWORD_IN// /}

# ── 1. Swap: n8n needs more than the e2-micro's 1 GB of RAM at peak ────────
step "Adding 2 GB swap"
if ! swapon --show | grep -q /swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ── 2. Docker ───────────────────────────────────────────────────────────────
step "Installing Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sh >/dev/null
fi
systemctl enable --now docker >/dev/null

# ── 3. Public address ───────────────────────────────────────────────────────
step "Finding this server's public IP"
IP=$(curl -fs -H "Metadata-Flavor: Google" \
  http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip \
  || curl -fs https://api.ipify.org)
[[ -n "$IP" ]] || { echo "No external IP found — give the VM an external IP and re-run."; exit 1; }
DOMAIN="n8n-${IP//./-}.sslip.io"
echo "    $IP  ->  https://$DOMAIN"

# ── 4. Secrets (generated once, then reused) ────────────────────────────────
N8N_ENCRYPTION_KEY=${N8N_ENCRYPTION_KEY:-$(openssl rand -hex 24)}
WEBHOOK_SECRET=${WEBHOOK_SECRET:-$(openssl rand -hex 24)}
EDITOR_PASSWORD=${EDITOR_PASSWORD:-$(openssl rand -base64 24 | tr -dc 'A-Za-z0-9' | head -c 20)}
umask 077
cat > secrets.env <<EOF
SMTP_USER=$SMTP_USER
N8N_ENCRYPTION_KEY=$N8N_ENCRYPTION_KEY
WEBHOOK_SECRET=$WEBHOOK_SECRET
EDITOR_PASSWORD=$EDITOR_PASSWORD
EOF
# docker compose reads .env for the ${...} values below (no passwords in it)
cat > .env <<EOF
DOMAIN=$DOMAIN
SMTP_USER=$SMTP_USER
N8N_ENCRYPTION_KEY=$N8N_ENCRYPTION_KEY
EOF
umask 022

# ── 5. Caddy (HTTPS) + n8n ──────────────────────────────────────────────────
step "Writing docker-compose.yml and Caddyfile"
EDITOR_HASH=$(docker run --rm caddy:2 caddy hash-password --plaintext "$EDITOR_PASSWORD")
cat > Caddyfile <<EOF
$DOMAIN {
	encode gzip
	# Webhooks are public (each one checks the X-Webhook-Secret header itself).
	@hooks path /webhook/* /healthz
	handle @hooks {
		reverse_proxy n8n:5678
	}
	# The editor sits behind a password, so nobody else can claim the n8n owner account.
	handle {
		basic_auth {
			admin $EDITOR_HASH
		}
		reverse_proxy n8n:5678
	}
}
EOF

cat > docker-compose.yml <<'EOF'
services:
  n8n:
    image: docker.n8n.io/n8nio/n8n:latest
    restart: unless-stopped
    environment:
      N8N_HOST: ${DOMAIN}
      N8N_PORT: "5678"
      N8N_PROTOCOL: https
      WEBHOOK_URL: https://${DOMAIN}/
      N8N_EDITOR_BASE_URL: https://${DOMAIN}/
      N8N_PROXY_HOPS: "1"
      N8N_ENCRYPTION_KEY: ${N8N_ENCRYPTION_KEY}
      GENERIC_TIMEZONE: Asia/Karachi
      TZ: Asia/Karachi
      N8N_RUNNERS_ENABLED: "true"
      # The workflows' "From" address is {{$env.SMTP_USER}}
      N8N_BLOCK_ENV_ACCESS_IN_NODE: "false"
      SMTP_USER: ${SMTP_USER}
      N8N_DIAGNOSTICS_ENABLED: "false"
      N8N_PERSONALIZATION_ENABLED: "false"
      EXECUTIONS_DATA_PRUNE: "true"
      EXECUTIONS_DATA_MAX_AGE: "168"
      NODE_OPTIONS: --max-old-space-size=512
    volumes:
      - n8n_data:/home/node/.n8n
  caddy:
    image: caddy:2
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy_data:/data
      - caddy_config:/config
    depends_on:
      - n8n
volumes:
  n8n_data:
  caddy_data:
  caddy_config:
EOF

step "Starting n8n and Caddy"
docker compose pull -q
docker compose up -d
for i in $(seq 1 60); do
  docker compose exec -T caddy wget -qO- http://n8n:5678/healthz >/dev/null 2>&1 && break
  sleep 3
done

n8n_cli() { docker compose exec -T n8n n8n "$@"; }
import_file() {   # import_file <local json> <import:credentials|import:workflow>
  local name; name=$(basename "$1")
  docker compose cp "$1" "n8n:/tmp/$name" >/dev/null
  docker compose exec -T -u root n8n chown node "/tmp/$name"
  n8n_cli "$2" --input="/tmp/$name" >/dev/null
  docker compose exec -T -u root n8n rm -f "/tmp/$name"
}

# ── 6. Credentials ──────────────────────────────────────────────────────────
step "Importing credentials"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
if [[ -n "$SMTP_PASSWORD_IN" ]]; then
  python3 - "$SMTP_USER" "$SMTP_PASSWORD_IN" > "$TMP/smtp-cred.json" <<'PY'
import json, sys
print(json.dumps([{"id": "1", "name": "Nexus SMTP", "type": "smtp", "data": {
    "user": sys.argv[1], "password": sys.argv[2], "host": "smtp.gmail.com", "port": 587,
    "secure": False, "disableStartTls": False}}]))
PY
  import_file "$TMP/smtp-cred.json" import:credentials
  echo "    Nexus SMTP ($SMTP_USER)"
else
  echo "    Nexus SMTP: kept the saved one"
fi
python3 - "$WEBHOOK_SECRET" > "$TMP/secret-cred.json" <<'PY'
import json, sys
print(json.dumps([{"id": "2", "name": "Nexus Webhook Secret", "type": "httpHeaderAuth",
                   "data": {"name": "X-Webhook-Secret", "value": sys.argv[1]}}]))
PY
import_file "$TMP/secret-cred.json" import:credentials
echo "    Nexus Webhook Secret"

# ── 7. Workflows ────────────────────────────────────────────────────────────
step "Importing and activating the ${#WORKFLOWS[@]} workflows"
for wf in "${WORKFLOWS[@]}"; do
  curl -fsSL "$REPO_RAW/$wf.workflow.json" -o "$TMP/$wf.json"
  import_file "$TMP/$wf.json" import:workflow
  # newer n8n: publish:workflow; older: update:workflow --active=true
  n8n_cli publish:workflow --id="$wf-wf" >/dev/null 2>&1 \
    || n8n_cli update:workflow --id="$wf-wf" --active=true >/dev/null 2>&1 \
    || echo "    (could not activate $wf from the command line — switch it on in the editor)"
  echo "    $wf"
done
docker compose restart n8n >/dev/null   # activation takes effect on restart

# ── 8. Check HTTPS + send a test email ──────────────────────────────────────
step "Waiting for HTTPS on https://$DOMAIN (first certificate can take a minute)"
ok=""
for i in $(seq 1 40); do
  if curl -fs -m 10 "https://$DOMAIN/healthz" >/dev/null 2>&1; then ok=1; break; fi
  sleep 5
done
if [[ -z "$ok" ]]; then
  echo "    HTTPS is not reachable. In Google Cloud: VM -> Edit -> tick 'Allow HTTP traffic' and"
  echo "    'Allow HTTPS traffic' -> Save, then run: sudo bash setup.sh   (it is safe to re-run)"
  exit 1
fi

step "Sending a test email to $SMTP_USER"
code=$(curl -s -o "$TMP/test.out" -w '%{http_code}' -X POST "https://$DOMAIN/webhook/send-email" \
  -H "Content-Type: application/json" -H "X-Webhook-Secret: $WEBHOOK_SECRET" \
  -d "{\"to\":\"$SMTP_USER\",\"subject\":\"NEXUS ERP n8n is live\",\"html\":\"<p>Your always-on n8n at https://$DOMAIN is sending email.</p>\"}")
if [[ "$code" == "200" ]]; then
  echo "    Sent — check the inbox of $SMTP_USER"
else
  echo "    FAILED (HTTP $code): $(head -c 300 "$TMP/test.out")"
  echo "    Usually a wrong Gmail App Password: re-run and enter it again."
fi

# ── 9. What to paste into Render ────────────────────────────────────────────
cat <<EOF

────────────────────────────────────────────────────────────────────────────
 n8n is running at https://$DOMAIN
 Editor login (browser prompt):  user admin  /  password $EDITOR_PASSWORD
 (all secrets are saved in $DIR/secrets.env — readable by root only)

 Paste these into Render -> your backend service -> Environment:

N8N_WEBHOOK_SECRET=$WEBHOOK_SECRET
N8N_EMAIL_WEBHOOK_URL=https://$DOMAIN/webhook/send-email
N8N_WEBHOOK_URL=https://$DOMAIN/webhook/vendor-reorder-email
N8N_CONTRACT_CONFIRMATION_WEBHOOK_URL=https://$DOMAIN/webhook/vendor-contract-confirmation
N8N_VENDOR_ORDER_WEBHOOK_URL=https://$DOMAIN/webhook/vendor-order-email
N8N_VENDOR_ORDER_SHIPMENT_LINK_WEBHOOK_URL=https://$DOMAIN/webhook/vendor-order-shipment-link
N8N_VENDOR_ORDER_PAYMENT_RELEASED_WEBHOOK_URL=https://$DOMAIN/webhook/vendor-order-payment-released
N8N_VENDOR_ORDER_STATUS_CHECKIN_WEBHOOK_URL=https://$DOMAIN/webhook/vendor-order-status-checkin
────────────────────────────────────────────────────────────────────────────
EOF
