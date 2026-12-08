"""
CI failure email. Runs in the `notify` job of .github/workflows/ci.yml,
only when at least one job failed.

  any failure       -> MAIL_USERNAME (the project mailbox, also the sender)
  critical failure  -> MAIL_USERNAME and CRITICAL_EMAIL

Sent through Gmail SMTP with an App Password. Addresses and the password
come from repository secrets, never from this file. Standard library only.
"""
import os
import smtplib
import ssl
import sys
from email.message import EmailMessage


def parse(pairs: str) -> dict[str, str]:
    out = {}
    for item in filter(None, (p.strip() for p in pairs.split(","))):
        job, _, result = item.partition("=")
        out[job] = result or "unknown"
    return out


username = os.environ.get("MAIL_USERNAME", "").strip()
password = os.environ.get("MAIL_PASSWORD", "").strip()
critical_to = os.environ.get("CRITICAL_EMAIL", "").strip()

critical = parse(os.environ.get("CRITICAL_RESULTS", ""))
other = parse(os.environ.get("OTHER_RESULTS", ""))
failed_critical = [j for j, r in critical.items() if r == "failure"]
failed_other = [j for j, r in other.items() if r == "failure"]

if not failed_critical and not failed_other:
    print("Nothing failed; no email sent.")
    sys.exit(0)

if not username or not password:
    # Don't turn a missing secret into a second failure — say so and stop.
    print("::warning::MAIL_USERNAME / MAIL_PASSWORD secrets are not set; no email sent. See .github/CI.md.")
    sys.exit(0)

is_critical = bool(failed_critical)
recipients = [username]
if is_critical:
    if critical_to:
        recipients.append(critical_to)
    else:
        print("::warning::Critical failure, but the CRITICAL_EMAIL secret is not set; sent to the project mailbox only.")

repo = os.environ.get("REPO", "")
branch = os.environ.get("BRANCH", "")
sha = os.environ.get("COMMIT_SHA", "")[:7]
message = (os.environ.get("COMMIT_MESSAGE", "") or "").strip().splitlines()
first_line = message[0] if message else "(no commit message)"
failed = failed_critical + failed_other

subject = f"[{'CRITICAL' if is_critical else 'CI'}] {repo} — {', '.join(failed)} failed on {branch}"

lines = [
    "A critical check failed: the app may not build or run." if is_critical
    else "A non-critical check failed. The app itself still builds and its tests pass.",
    "",
    f"Repository: {repo}",
    f"Branch:     {branch}",
    f"Commit:     {sha} — {first_line}",
    f"Pushed by:  {os.environ.get('ACTOR', '')}",
    "",
    "Results:",
]
for job, result in critical.items():
    lines.append(f"  {job:<10} {result}   (critical)")
for job, result in other.items():
    lines.append(f"  {job:<10} {result}")
lines += ["", f"Logs: {os.environ.get('RUN_URL', '')}"]

msg = EmailMessage()
msg["Subject"] = subject
msg["From"] = f"NEXUS ERP CI <{username}>"
msg["To"] = ", ".join(recipients)
msg.set_content("\n".join(lines))

with smtplib.SMTP_SSL("smtp.gmail.com", 465, context=ssl.create_default_context(), timeout=30) as smtp:
    smtp.login(username, password)
    smtp.send_message(msg)

print(f"Email sent to {len(recipients)} recipient(s): {'critical' if is_critical else 'non-critical'} failure in {', '.join(failed)}.")
