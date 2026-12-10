# VEMA_PIPELINE.md

What currently works in the VEMA complaint pipeline (voice + chat intake →
classification → routing → resolution), and how a complaint moves through
each portal. See `VEMA_BACKEND_WIRING.md` for the deeper API/taxonomy notes
this summarises.

## Stack

FastAPI + SQLAlchemy + PostgreSQL. `faster-whisper` (small) for STT,
Kokoro for TTS, Mistral for NLU, APScheduler for the reminder job. The
three integrations are optional — each has an offline fallback (see
[Dev-mode fallbacks](#dev-mode-fallbacks)).

## What's working

### Intake

| Capability | State |
|---|---|
| **Voice complaints** — recorded in-browser, transcribed locally by faster-whisper; customer edits the transcript before it's submitted | ✅ working |
| **Chat complaints** — typed, same review-before-submit step (Submit / Re-record / Discard) | ✅ working |
| **Spoken reply** — VEMA's acknowledgement read back via Kokoro TTS | ⚙️ dev-mode (text-only) |

### Classification & routing

| Capability | State |
|---|---|
| **NLU classification** into 8 categories + subtype + severity — Mistral when `MISTRAL_API_KEY` is set, deterministic keyword classifier otherwise | ✅ working |
| **Three-tier severity** (`small` / `medium` / `critical`) from taxonomy defaults with per-subtype overrides | ✅ working |
| **Routing**: `small` is closed automatically; `medium` tries automatic resolution first, else goes to Customer Representatives; `critical` goes straight to Representatives **and** Admin | ✅ working |

### Representative handling

| Capability | State |
|---|---|
| **New-ticket notification** with a **Review** button that opens the ticket (Ticket Log for reps, Complaints for admins) | ✅ working |
| **Reminder cadence** while unresolved — every 15 min (critical) / 30 min (medium) to reps; critical and admin-escalated tickets remind admins too | ✅ working |
| **Escalate to Admin** (any severity) notifies the admins and adds them to the ticket's reminders | ✅ working |
| **CR dashboard** (tickets ordered by SLA pressure) + **full ticket log** with sort (`recent` / `priority`) and filters | ✅ working |
| **Ticket detail** with the complete conversation + system-event history; **Resolve** (with note) or **Escalate to Admin** | ✅ working |
| **Log a complaint manually** — representative records a walk-in / phone-in on the customer's behalf | ✅ working |

### Customer follow-up

| Capability | State |
|---|---|
| **"Your Tickets"** list with live status for the signed-in customer | ✅ working |
| **Withdraw a complaint** — only while `open` / `auto_resolved`; blocked once a representative is on it | ✅ working |
| **Resolution email** to the customer when a ticket closes | ✅ working (dev-mode delivery: console) |

## The pipeline, end to end

```mermaid
flowchart LR
    V["Voice"] --> T["Transcribe<br/>(faster-whisper)"]
    C["Chat"] --> R
    T --> R["Review & confirm<br/>edit / re-record / discard"]
    R --> CL["Classify<br/>Mistral, else keyword"]
    CL --> S["Severity"]
    S -->|small, medium| AR["Closed automatically"]
    S -->|"medium, if that fails"| ES["Customer Representatives"]
    S -->|critical| EA["Representatives + Admin"]
    AR --> RE["Reply + resolution email"]
    ES --> RE
    EA --> RE
```

Both channels converge on a customer-confirmed review step — **no ticket
exists until the customer presses Submit**. Classification assigns a
category and severity tier; the tier decides who is notified and how often
they are reminded. Before filing, VEMA asks once more "Is there anything
else I can help you with?". It only answers questions from its knowledge
base, declines anything not about electricity with a redirect, and ends the
session (for 5 minutes) after 3 off-topic messages. Every step is written to the ticket's event log
(`complaint_events`).

## Severity routing

```mermaid
flowchart LR
    SM["small"] --> SMR["Closed automatically<br/>never reaches a CR"]
    MD["medium"] --> MDA["Attempt resolution"]
    MDA -->|resolved| MDR["Auto-resolved<br/>Resolved tab"]
    MDA -->|inconclusive| MDE["Customer Representatives<br/>first notified at 30 min,<br/>then every 30 min"]
    CRI["critical"] --> CRE["Representatives + Admin<br/>remind both every 15 min"]
    MDE -->|"Escalate to Admin"| AD["Admin notified<br/>and reminded too"]
```

Severity comes from taxonomy defaults, with specific subtypes overriding
their category (e.g. `wrongful disconnection` is critical even though its
category default is medium). A `small` ticket is always closed by the
system, with VEMA's resolution or a generic acknowledgement. Admins only
hear about a medium ticket when a representative clicks **Escalate to Admin**.

| Tier | Default categories | Path | Reminder |
|---|---|---|---|
| 🟢 `small` | Billing, Customer Service | Closed automatically | — |
| 🟡 `medium` | Meter, New Connection, Payment & Refund | Try auto-resolve, else Customer Representatives | first at 30 min, then every 30 min |
| 🔴 `critical` | Power Supply, Infrastructure, Fraud/Theft | Representatives + Admin | every 15 min (both) |

## Customer Portal

One screen: a voice/chat composer and the customer's own ticket list. The
customer always sees and can edit what will be submitted before a ticket is
created, and can withdraw a ticket while it is still unhandled.

```mermaid
flowchart LR
    IN["Speak / type"] --> TR["Transcribe<br/>(voice only)"]
    TR --> RV["Review & edit<br/>submit / re-record / discard"]
    IN --> RV
    RV -->|Submit| TK["Ticket created"]
    TK --> RP["VEMA reply<br/>text + audio*"]
    RP --> YT["Your Tickets"]
    YT -.->|"while open / auto_resolved"| WD["Withdrawn"]
```

\* audio reply requires Kokoro TTS — currently text-only.

```
POST   /api/complaints/voice/transcribe   # audio → transcript, no ticket
POST   /api/complaints/voice              # confirmed transcript → ticket
POST   /api/complaints/chat               # confirmed text → ticket
GET    /api/complaints/mine
DELETE /api/complaints/{id}               # withdraw — open / auto_resolved only
```

## Customer Representative Portal

Tickets arrive two ways — escalated by VEMA, or logged by the
representative for a walk-in / phone-in. The dashboard surfaces what is
closest to breaching its reminder SLA; the log is the full record.

```mermaid
flowchart LR
    EV["Escalated by VEMA"] --> POOL["Ticket pool"]
    LOG["Log Complaint<br/>(manual intake)"] --> POOL
    POOL --> DASH["Dashboard<br/>ordered by SLA pressure"]
    POOL --> ALL["All Tickets<br/>sort / filter / recent-or-priority"]
    DASH --> DET["Ticket detail<br/>+ conversation history"]
    ALL --> DET
    DET --> RES["Resolve + note"]
    DET --> ADM["Escalate to Admin"]
    RES --> EM["Customer email"]
    SCH["Reminder scheduler<br/>15 min critical, 30 min medium"] -.->|"re-notify while escalated"| POOL
```

A representative opens a ticket from either view, reads the full event
history (voice transcript, classification, escalations, prior reminders),
then resolves it with a note — which emails the customer — or escalates it
to Admin. The scheduler keeps re-notifying while a ticket sits `escalated`.

```
GET    /api/complaints?order=recent|priority   # the log
GET    /api/complaints/{id}                     # detail + events
POST   /api/complaints/manual                   # log a walk-in / phone-in
PATCH  /api/complaints/{id}                      # action: resolve | escalate
```

## Admin Portal

Admin is the fall-through for anything a representative can't close, and
has oversight of every ticket. The complaints view is a lighter
open / resolved queue.

```mermaid
flowchart LR
    CRE["CR action: Escalate to Admin"] --> NT["Notification"]
    NT --> CMP["Complaints<br/>open / resolved tabs"]
    CMP --> RS["Resolve<br/>+ customer email"]
    ACC["Full read + act access across every portal's data<br/>(role guards always include admin)"] -.-> CMP
```

Escalating to Admin adds an event to the ticket and notifies every admin;
the ticket itself stays in the same table. Because every role guard
implicitly includes `admin`, an admin can also act on tickets directly
through the same endpoints the representative uses.

## Dev-mode fallbacks

Three integrations are optional and currently running their offline path.
The full ticket lifecycle — classify, route, auto-resolve or escalate,
remind, resolve — runs identically with or without them. Set the keys in
`ai-module/.env` to switch each on.

| Integration | Unset behaviour |
|---|---|
| **Mistral NLU** (`MISTRAL_API_KEY`) | deterministic keyword classifier |
| **Kokoro TTS** (`kokoro` package) | text-only replies |
| **SMTP** (`SMTP_USER` / `SMTP_PASSWORD`) | outbound email printed to the console |
