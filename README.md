# RecallOps AI — Dynamic Incident Response Platform

RecallOps AI is a dynamic, multi-workspace, database-driven Incident Response platform inspired by the Rootly dashboard and powered by **Vectorize Hindsight** experiential memory, **Groq LLM** reasoning, **Sentry**, and **OpenTelemetry**.

---

## Key Architectural Principles

- **Zero Hardcoded Data**: Every incident, alert, schedule, responder, metric, heatmap, status check, workflow execution, and retrospective is stored in SQLite (`recallops.db`) or retrieved from real external APIs. Fresh workspaces start clean with empty states.
- **Honest Integration States**: Unconfigured integrations (**Vectorize Hindsight**, **Groq LLM**, **Sentry**, **Twilio Live Call Routing**, **Slack/SMTP Paging**) report `Not Connected` with configuration links—never fabricated AI results or fake notification deliveries.
- **Multi-Tenant Workspace Isolation & RBAC**: JWT authentication (`admin`, `responder`, `viewer` roles), PBKDF2-HMAC-SHA256 password hashing, per-workspace isolation, and per-application Hindsight memory banks (`ws-{workspace_id}-app-{slug}`).
- **Human-in-the-Loop Safety**: Consequential remediation steps require explicit human approval, and logs/alerts are isolated as untrusted input in LLM prompts.

---

## Dashboard Modules

1. **Home (`/`)**: Authenticated user greeting, global incident filter, active incident cards with live durations, and dynamic **Incident Insights** (All/My Incidents, month/year selector, real DB activity heatmap, 6-month trends, and period-over-period comparisons or `"Insufficient data"`).
2. **Alerts (`/alerts`)**: Tabs for **Alerts**, **Sources**, **Routes**, **Live Call Routing**, **Heartbeats**, **Urgency**, and **Grouping**. Includes search, sorting, pagination, bulk actions, deduplication, WebSocket Live Mode, Start Paging, and Alert-to-Incident conversion.
3. **On-Call (`/on-call`)**: Tabs for **Schedules** (with dynamic current/next responders + Weekly/Monthly calendar, holiday config, `.ics` export), **Shifts**, **Escalation Policies**, **Readiness Report**, and **Pay Calculator**.
4. **Incidents (`/incidents`, `/incidents/:id`)**: Full SEV0–SEV3 lifecycle, timeline events, stack traces, real Hindsight memory recall, Groq AI investigation, RAG runbooks, human approval queue, resolution attempts, `@RecallOps` developer notes, health probe recovery verification, and Groq retrospective drafting.
5. **Post-Incident (`/post-incident`)**: **Retrospectives** (overdue/incomplete/avg completion KPIs, expandable details, edit/approve & retain to Hindsight) and **Follow-ups** (task CRUD + overdue detection).
6. **Status Pages (`/status-pages`)**: Real HTTP health probes, stored uptime history, active/previous incidents, and scheduled maintenance.
7. **Metrics (`/metrics`)**: Database-computed MTTD, MTTA, MTTR, recurrence rate, alert volume, severity distribution, responder workload, and runbook effectiveness.
8. **AI & Agents (`/ai-agents`)**: Real Groq + Hindsight Q&A, Hindsight Recall/Reflect Explorer, live bank inspection, and learning activity references.
9. **Catalogs (`/catalogs`)**: Full CRUD for Applications, Services, Dependencies, Teams, Users, Environments, and Runbooks.
10. **Workflows (`/workflows`)**: Database-backed triggers, conditions, actions, toggle, manual run, and execution logs.
11. **Settings (`/settings`)**: Profile, workspace, masked integration credentials, severities, and security audit log.

---

## API Credential Configuration

Backend environment variables in `backend/.env` serve as the authoritative configuration source (secrets are stored on the backend and masked in API responses):

- **Vectorize Hindsight**: Set `HINDSIGHT_API_URL` (e.g., `http://localhost:8888` for Docker/self-hosted Hindsight or `https://api.hindsight.ai` for Cloud) and `HINDSIGHT_API_KEY`.
- **Groq LLM**: Set `GROQ_API_KEY` and `GROQ_MODEL` (default `openai/gpt-oss-120b`).
- **Sentry**: Set `SENTRY_AUTH_TOKEN`, `SENTRY_ORG_SLUG`, `SENTRY_PROJECT_SLUG`, and optional `SENTRY_CLIENT_SECRET` for webhook HMAC verification.
- **OpenTelemetry / Astronomy Shop**: Point your OTel collector or app to `POST /api/integrations/otel/ingest/{workspace_id}` (supports standard OTLP/JSON `resourceLogs` or JSON exception payloads).

---

## Windows PowerShell Setup & Execution

### 1. Environment & Database Migrations (Alembic)

```powershell
cd d:\incidentmicrosoft
Copy-Item .env.example .env

cd d:\incidentmicrosoft\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m alembic upgrade head
```

### 2. Start Backend API (`http://127.0.0.1:8000`)

```powershell
cd d:\incidentmicrosoft\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Start Frontend (`http://localhost:5173`)

Open a second PowerShell terminal:

```powershell
cd d:\incidentmicrosoft\frontend
npm.cmd install
npm.cmd run dev
```

---

## Optional Demonstration Environment & Target Error App

RecallOps AI **never** seeds demo records automatically. To spin up an isolated demonstration workspace and a real error-producing service for local testing:

```powershell
# 1. Optional: Create a separate 'RecallOps Demo Environment' workspace
cd d:\incidentmicrosoft\backend
.\.venv\Scripts\python.exe seed_demo.py

# 2. Optional: Run the lightweight local error-producing target service (port 8090)
.\.venv\Scripts\python.exe -m uvicorn demo_target_app:app --host 127.0.0.1 --port 8090

# Trigger a real runtime exception sent to RecallOps AI (replace <WORKSPACE_ID> with your workspace ID):
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8090/trigger-error/<WORKSPACE_ID>?mode=otel"
```

---

## End-to-End Verification Script

With the backend running (or via `verify_e2e.py` against a clean migrated DB):

```powershell
cd d:\incidentmicrosoft\backend
.\.venv\Scripts\python.exe verify_e2e.py
```
