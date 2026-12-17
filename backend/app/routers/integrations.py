from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, check_rate_limit, get_current_auth, require_responder
from app.config import get_settings, mask_secret
from app.database import get_db
from app.models import (
    Application,
    HindsightMemoryRef,
    Incident,
    Runbook,
    Service,
    Workspace,
)
from app.services.groq_service import groq_service
from app.services.hindsight_service import hindsight_service
from app.services.incident_engine import incident_engine
from app.services.sentry_service import monitoring_service
from app.services.twilio_voice_service import twilio_voice_service
from app.services.workflow_engine import workflow_engine
from app.ws_manager import ws_manager

router = APIRouter(prefix="/api", tags=["integrations-ai"])


# ---------------- Sentry & OpenTelemetry Ingestion ----------------


@router.post("/integrations/sentry/webhook/{workspace_id}")
async def sentry_webhook(
    workspace_id: int,
    request: Request,
    sentry_hook_signature: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    check_rate_limit(request, 120)
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found")

    raw_bytes = await request.body()
    if not monitoring_service.verify_sentry_signature(db, workspace_id, raw_bytes, sentry_hook_signature):
        raise HTTPException(status_code=401, detail="Invalid Sentry webhook signature")

    payload = await request.json()
    parsed = monitoring_service.parse_sentry_payload(payload)
    alert, is_new = monitoring_service.ingest_normalized_alert(db, workspace_id, parsed)

    if is_new:
        workflow_engine.execute_trigger(
            db,
            workspace_id,
            "alert_received",
            {"alert_id": alert.id, "urgency": alert.urgency, "title": alert.title, "service_slug": parsed.get("service_slug", "")},
            alert.alert_key,
        )
    ws_manager.broadcast_sync(f"ws:{workspace_id}", {"type": "alert_ingested", "alert_key": alert.alert_key, "is_new": is_new})
    return {"ok": True, "alert_id": alert.id, "alert_key": alert.alert_key, "is_new": is_new, "occurrence_count": alert.occurrence_count}


@router.post("/integrations/sentry/poll")
async def poll_sentry(
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    res = await monitoring_service.poll_sentry_issues(db, auth.workspace.id)
    if res.get("ok"):
        ws_manager.broadcast_sync(f"ws:{auth.workspace.id}", {"type": "alerts_updated"})
    return res


@router.post("/integrations/otel/ingest/{workspace_id}")
async def ingest_otel(
    workspace_id: int,
    request: Request,
    x_otel_token: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    """Ingests OpenTelemetry OTLP/JSON logs or spans (e.g., Astronomy Shop / opentelemetry-demo)."""
    check_rate_limit(request, 180)
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    if not ws:
        raise HTTPException(status_code=404, detail="Workspace not found")

    expected_tok = monitoring_service.resolve_otel_cfg(db, workspace_id)["ingest_token"]
    if expected_tok and x_otel_token != expected_tok:
        raise HTTPException(status_code=401, detail="Invalid X-OTel-Token")

    payload = await request.json()
    events = monitoring_service.parse_otel_payload(payload)
    ingested = []
    for ev in events:
        alr, is_new = monitoring_service.ingest_normalized_alert(db, workspace_id, ev)
        if is_new:
            workflow_engine.execute_trigger(
                db,
                workspace_id,
                "alert_received",
                {"alert_id": alr.id, "urgency": alr.urgency, "title": alr.title, "service_slug": ev.get("service_slug", "")},
                alr.alert_key,
            )
        ingested.append({"alert_id": alr.id, "alert_key": alr.alert_key, "is_new": is_new})

    if ingested:
        ws_manager.broadcast_sync(f"ws:{workspace_id}", {"type": "alerts_updated"})
    return {"ok": True, "ingested": ingested}


# ---------------- AI & Agents + Real Vectorize Hindsight Explorer ----------------


@router.get("/ai/status")
def get_ai_and_hindsight_status(
    probe: bool = Query(True),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    return {
        "hindsight": hindsight_service.get_status(db, ws_id, probe=probe),
        "groq": groq_service.get_status(db, ws_id, probe=probe),
        "sentry": monitoring_service.get_sentry_status(db, ws_id, probe=probe),
        "otel": monitoring_service.get_otel_status(db, ws_id),
        "twilio": twilio_voice_service.get_status(probe=probe),
    }


@router.get("/ai/band-desktop")
def get_band_desktop_status(auth: AuthContext = Depends(get_current_auth)):
    s = get_settings()
    band_key = (s.band_api_key or "").strip()
    try:
        import band_sdk  # type: ignore
        sdk_installed = True
    except Exception:
        sdk_installed = False

    configured = bool(band_key and sdk_installed)
    missing = []
    if not sdk_installed:
        missing.append("band-sdk / band-mcp package not installed in backend environment")
    if not band_key:
        missing.append("BAND_API_KEY not set in backend/.env")

    return {
        "provider": "band_ai_desktop",
        "connected": configured,
        "status": "connected" if configured else "not_configured",
        "sdk_installed": sdk_installed,
        "api_key_masked": mask_secret(band_key),
        "error": "" if configured else f"Blocker: {'; '.join(missing)}. Obtain a key at app.band.ai/settings/api-keys and run band-mcp with RecallOps AI endpoints.",
    }


@router.get("/ai/hindsight/memories")
def list_hindsight_memories(
    application_id: Optional[int] = None,
    service_id: Optional[int] = None,
    incident_id: Optional[int] = None,
    search: str = "",
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    apps = db.query(Application).filter(Application.workspace_id == ws_id).all()
    target_app = None
    if application_id is not None:
        target_app = next((a for a in apps if a.id == application_id), None)
        if not target_app:
            raise HTTPException(status_code=404, detail="Application not found in workspace")
    bank_id = hindsight_service.bank_id_for_app(ws_id, target_app, "general")

    # Fetch real records from Hindsight API if an app bank is selected or probe default bank
    live_res = hindsight_service.list_memories(db, ws_id, bank_id)

    # Also return workspace-scoped HindsightMemoryRef learning activity
    q = db.query(HindsightMemoryRef).filter(HindsightMemoryRef.workspace_id == ws_id)
    if application_id:
        q = q.filter(HindsightMemoryRef.application_id == application_id)
    if service_id:
        q = q.filter(HindsightMemoryRef.service_id == service_id)
    if incident_id:
        q = q.filter(HindsightMemoryRef.incident_id == incident_id)

    refs = q.order_by(HindsightMemoryRef.created_at.desc()).limit(100).all()
    if search.strip():
        s = search.strip().lower()
        refs = [r for r in refs if s in (r.summary_preview or "").lower() or s in r.bank_id.lower()]

    return {
        "bank_id": bank_id,
        "hindsight_live": live_res,
        "learning_activity": [
            {
                "id": r.id,
                "bank_id": r.bank_id,
                "hindsight_memory_id": r.hindsight_memory_id,
                "operation": r.operation,
                "application_id": r.application_id,
                "service_id": r.service_id,
                "incident_id": r.incident_id,
                "verified_outcome": r.verified_outcome,
                "outcome_label": r.outcome_label,
                "summary_preview": r.summary_preview,
                "status": r.status,
                "error_detail": r.error_detail,
                "created_at": r.created_at.isoformat(),
            }
            for r in refs
        ],
    }


class HindsightQueryIn(BaseModel):
    application_id: Optional[int] = None
    query: str
    limit: int = 8


def _resolve_workspace_app_bank(db: Session, ws_id: int, application_id: Optional[int]) -> tuple[Optional[Application], str]:
    if application_id is None:
        return None, hindsight_service.bank_id_for_app(ws_id, None, "general")
    app = db.query(Application).filter(Application.id == application_id, Application.workspace_id == ws_id).first()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found in workspace")
    return app, hindsight_service.bank_id_for_app(ws_id, app, "general")


@router.post("/ai/hindsight/recall")
def run_hindsight_recall(
    payload: HindsightQueryIn,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    app, bank_id = _resolve_workspace_app_bank(db, ws_id, payload.application_id)
    return hindsight_service.recall(
        db, ws_id, bank_id, payload.query, limit=payload.limit, application_id=app.id if app else None
    )


@router.post("/ai/hindsight/reflect")
def run_hindsight_reflect(
    payload: HindsightQueryIn,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    app, bank_id = _resolve_workspace_app_bank(db, ws_id, payload.application_id)
    return hindsight_service.reflect(
        db, ws_id, bank_id, payload.query, application_id=app.id if app else None
    )


class AgentAskIn(BaseModel):
    question: str
    application_id: Optional[int] = None
    incident_id: Optional[int] = None


@router.post("/ai/ask")
def ask_ai_agent(
    payload: AgentAskIn,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    app, bank_id = _resolve_workspace_app_bank(db, ws_id, payload.application_id)

    # Retrieve real incidents from DB
    inc_q = db.query(Incident).filter(Incident.workspace_id == ws_id)
    if payload.incident_id:
        inc_q = inc_q.filter(Incident.id == payload.incident_id)
    incs = inc_q.order_by(Incident.created_at.desc()).limit(10).all()
    inc_records = [
        {
            "incident_key": i.incident_key,
            "title": i.title,
            "severity": i.severity,
            "status": i.status,
            "error_message": i.error_message,
            "resolution_summary": i.resolution_summary,
        }
        for i in incs
    ]

    # Retrieve real Hindsight memories
    recall_res = hindsight_service.recall(db, ws_id, bank_id, payload.question, limit=8)
    rbs = incident_engine.retrieve_rag_runbooks(db, ws_id, payload.question)

    ans = groq_service.answer_agent_question(
        db=db,
        workspace_id=ws_id,
        question=payload.question,
        incident_records=inc_records,
        hindsight_memories=recall_res.get("results", []),
        runbooks=rbs,
    )
    return {
        "ok": ans["ok"],
        "answer": ans.get("answer", ""),
        "error": ans.get("error", ""),
        "model": ans.get("model", ""),
        "hindsight_status": recall_res.get("status"),
        "hindsight_error": recall_res.get("error", ""),
        "hindsight_memories": recall_res.get("results", []),
        "rag_runbooks": rbs,
    }
