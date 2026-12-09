"""
Post-deploy check for the `deploy` job in .github/workflows/ci.yml.

Polls the live backend's /health until it reports the commit that was just
deployed (Render exposes it as RENDER_GIT_COMMIT, which main.py returns as
"commit") with the database connected. Fails after the timeout, so a broken
deploy shows up as a failed run and triggers the failure email.

A free Render service sleeps when idle and takes ~1 minute to wake, and a
Docker build takes several minutes, hence the long timeout.

Usage: python wait_for_deploy.py https://nexus-erp-api.onrender.com <sha>
Standard library only.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

base = sys.argv[1].rstrip("/")
want = sys.argv[2]
# Render's free plan has taken ~40-45 minutes per Docker deploy here (no
# build cache, wheels compiled from scratch), so 20 minutes reported working
# deploys as failures. Override with DEPLOY_WAIT_MINUTES.
timeout_s = int(os.environ.get("DEPLOY_WAIT_MINUTES", "50")) * 60
interval_s = 20

deadline = time.monotonic() + timeout_s
last = "no response yet"
while time.monotonic() < deadline:
    try:
        with urllib.request.urlopen(base + "/health", timeout=60) as res:
            body = json.loads(res.read() or b"{}")
        commit = body.get("commit", "")
        db = body.get("db_connected")
        last = f"commit={commit[:7] or '(none)'} db_connected={db}"
        if commit == want and db:
            print(f"Live: {base} is running {want[:7]} with the database connected.")
            sys.exit(0)
        if commit == want and not db:
            print(f"New commit is live but the database is not connected; still waiting. ({last})")
    except (urllib.error.URLError, TimeoutError, ValueError) as e:
        last = f"{type(e).__name__}: {e}"
    print(f"Waiting for {want[:7]}... ({last})")
    time.sleep(interval_s)

print(f"::error::{base} did not report commit {want[:7]} within {timeout_s // 60} minutes. Last: {last}. "
      "Check the deploy log in the Render dashboard.")
sys.exit(1)
