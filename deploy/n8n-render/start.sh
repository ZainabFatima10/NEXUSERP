#!/bin/sh
# Entry point of the n8n image on Render. On every boot it points n8n at
# Neon (so workflows, credentials and run history survive Render's restarts,
# its disk is wiped on each one), re-imports the workflows and the webhook
# secret from the repo, activates them all, then starts n8n.
set -e

for v in DATABASE_URL N8N_ENCRYPTION_KEY N8N_WEBHOOK_SECRET MAIL_RELAY_URL MAIL_RELAY_KEY; do
  eval "val=\${$v:-}"
  [ -n "$val" ] || { echo "[n8n] missing env var $v" >&2; exit 1; }
done

# Neon's connection string -> n8n's DB_* settings. The "-pooler" host is
# swapped for the direct one: n8n's migrations need a session connection.
eval "$(node -e '
  const u = new URL(process.env.DATABASE_URL);
  const q = (s) => "\x27" + String(s).replace(/\x27/g, "\x27\\\x27\x27") + "\x27";
  const set = (k, v) => console.log(`export ${k}=${q(v)}`);
  set("DB_POSTGRESDB_HOST", u.hostname.replace("-pooler.", "."));
  set("DB_POSTGRESDB_PORT", u.port || "5432");
  set("DB_POSTGRESDB_DATABASE", decodeURIComponent(u.pathname.slice(1)));
  set("DB_POSTGRESDB_USER", decodeURIComponent(u.username));
  set("DB_POSTGRESDB_PASSWORD", decodeURIComponent(u.password));
')"
export DB_TYPE=postgresdb
export DB_POSTGRESDB_SCHEMA="${DB_POSTGRESDB_SCHEMA:-n8n}"
export DB_POSTGRESDB_SSL_ENABLED="${DB_POSTGRESDB_SSL_ENABLED:-true}"
export DB_POSTGRESDB_POOL_SIZE="${DB_POSTGRESDB_POOL_SIZE:-2}"

export N8N_PORT="${PORT:-5678}"
if [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export WEBHOOK_URL="$RENDER_EXTERNAL_URL/"
  export N8N_EDITOR_BASE_URL="$RENDER_EXTERNAL_URL/"
  export N8N_PROXY_HOPS=1
fi
export N8N_BLOCK_ENV_ACCESS_IN_NODE=false   # the workflows read MAIL_RELAY_* from $env
export GENERIC_TIMEZONE="${GENERIC_TIMEZONE:-Asia/Karachi}"
export EXECUTIONS_DATA_PRUNE=true EXECUTIONS_DATA_MAX_AGE=168 EXECUTIONS_DATA_PRUNE_MAX_COUNT=2000
export N8N_DIAGNOSTICS_ENABLED=false N8N_VERSION_NOTIFICATIONS_ENABLED=false N8N_PERSONALIZATION_ENABLED=false
export N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true

# The one credential the workflows use: the X-Webhook-Secret header check.
node -e '
  const cred = [{ id: "2", name: "Nexus Webhook Secret", type: "httpHeaderAuth",
    data: { name: "X-Webhook-Secret", value: process.env.N8N_WEBHOOK_SECRET } }];
  require("fs").writeFileSync("/tmp/nexus-cred.json", JSON.stringify(cred), { mode: 0o600 });
'
n8n import:credentials --input=/tmp/nexus-cred.json
rm -f /tmp/nexus-cred.json
n8n import:workflow --separate --input=/opt/nexus/workflows
n8n update:workflow --all --active=true

exec n8n start
