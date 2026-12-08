"""
API smoke test for CI: the backend is already running against a fresh
Postgres with every migration applied. Read-only requests plus the login
endpoint — nothing here creates orders, tickets or emails.

Usage: python smoke_test.py http://127.0.0.1:8000
Standard library only.
"""
import json
import sys
import urllib.error
import urllib.request

BASE = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else "http://127.0.0.1:8000"

# Seeded dev accounts (migrations) — see CLAUDE.md "Roles & auth".
SEEDED_PASSWORD = "nexus2026"
ACCOUNTS = {
    "admin@nexus.pk": "admin",
    "cr@nexus.pk": "customer_rep",
    "procurement@nexus.pk": "procurement_manager",
}

failures: list[str] = []
passed = 0


def call(method: str, path: str, body: dict | None = None, token: str | None = None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            raw = res.read()
            status = res.status
    except urllib.error.HTTPError as e:
        raw = e.read()
        status = e.code
    try:
        payload = json.loads(raw) if raw else None
    except ValueError:
        payload = None
    return status, payload


def check(name: str, ok: bool, detail: str = "") -> None:
    global passed
    if ok:
        passed += 1
        print(f"  ok    {name}")
    else:
        failures.append(name)
        print(f"  FAIL  {name}  {detail}")


print(f"Smoke test against {BASE}")

status, body = call("GET", "/health")
check("GET /health returns 200", status == 200, f"got {status}")
check("health reports status=running", bool(body) and body.get("status") == "running", f"got {body}")

tokens: dict[str, str] = {}
for email, role in ACCOUNTS.items():
    status, body = call("POST", "/api/auth/login", {"email": email, "password": SEEDED_PASSWORD})
    ok = status == 200 and bool(body) and bool(body.get("token"))
    check(f"login {email}", ok, f"got {status}")
    if ok:
        tokens[role] = body["token"]
        check(f"{email} has role {role}", body.get("user", {}).get("role") == role, f"got {body.get('user')}")

status, _ = call("POST", "/api/auth/login", {"email": "admin@nexus.pk", "password": "definitely-wrong"})
check("login with a wrong password is rejected (401)", status == 401, f"got {status}")

PROTECTED = [
    "/api/inventory/overview",
    "/api/procurement/orders",
    "/api/complaints",
    "/api/notifications",
    "/api/forecast",
]
admin = tokens.get("admin")
for path in PROTECTED:
    status, _ = call("GET", path)
    check(f"GET {path} without a token is rejected (401)", status == 401, f"got {status}")
    if admin:
        status, _ = call("GET", path, token=admin)
        check(f"GET {path} as admin returns 200", status == 200, f"got {status}")

status, body = call("GET", "/api/complaints/categories")
check("GET /api/complaints/categories returns a non-empty list", status == 200 and isinstance(body, list) and len(body) > 0, f"got {status}")

if admin:
    status, body = call("GET", "/api/forecast", token=admin)
    days = (body or {}).get("forecast", [])
    check("forecast covers 7 days", len(days) == 7, f"got {len(days)}")

# Role gate: a customer rep must not reach an admin-only inventory endpoint
cr = tokens.get("customer_rep")
if cr:
    status, _ = call("GET", "/api/forecast", token=cr)
    check("customer rep is refused the admin-only forecast (403)", status == 403, f"got {status}")

print(f"\n{passed} passed, {len(failures)} failed")
sys.exit(1 if failures else 0)
