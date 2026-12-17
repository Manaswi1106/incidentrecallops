from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, record_audit, require_admin, require_responder
from app.config import mask_secret
from app.database import get_db
from app.models import (
    Alert,
    AuditLog,
    HindsightMemoryRef,
    Incident,
    IntegrationConfig,
    Investigation,
    ResolutionAttempt,
    Retrospective,
    Runbook,
    Service,
    SeverityDefinition,
    User,
    Workflow,
    WorkflowExecution,
)
from app.services.groq_service import groq_service
from app.services.hindsight_service import hindsight_service
from app.services.sentry_service import monitoring_service
from app.services.twilio_voice_service import twilio_voice_service
from app.services.workflow_engine import workflow_engine

router = APIRouter(prefix="/api", tags=["workflows-metrics-settings"])


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


# ---------------- Workflows ----------------


class WorkflowIn(BaseModel):
    name: str
    description: str = ""
    trigger_type: str
    conditions: list[dict] = []
    actions: list[dict] = []
    enabled: bool = True


@router.get("/workflows")
def list_workflows(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    wfs = db.query(Workflow).filter(Workflow.workspace_id == ws_id).order_by(Workflow.created_at.desc()).all()
    execs = (
        db.query(WorkflowExecution)
        .filter(WorkflowExecution.workspace_id == ws_id)
        .order_by(WorkflowExecution.executed_at.desc())
        .limit(50)
        .all()
    )
    return {
        "workflows": [
            {
                "id": w.id,
                "name": w.name,
                "description": w.description,
                "trigger_type": w.trigger_type,
                "conditions": w.conditions_json or [],
                "actions": w.actions_json or [],
                "enabled": w.enabled,
            }
            for w in wfs
        ],
        "executions": [
            {
                "id": e.id,
                "workflow_id": e.workflow_id,
                "trigger_event": e.trigger_event,
                "entity_ref": e.entity_ref,
                "status": e.status,
                "actions_log": e.actions_log_json or [],
                "error_message": e.error_message,
                "executed_at": e.executed_at.isoformat(),
            }
            for e in execs
        ],
    }


@router.post("/workflows")
def create_workflow(payload: WorkflowIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    wf = Workflow(
        workspace_id=auth.workspace.id,
        name=payload.name,
        description=payload.description,
        trigger_type=payload.trigger_type,
        conditions_json=payload.conditions,
        actions_json=payload.actions,
        enabled=payload.enabled,
    )
    db.add(wf)
    db.commit()
    db.refresh(wf)
    return {"id": wf.id}


@router.post("/workflows/{workflow_id}/toggle")
def toggle_workflow(workflow_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.workspace_id == auth.workspace.id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    wf.enabled = not wf.enabled
    db.commit()
    return {"enabled": wf.enabled}


@router.post("/workflows/{workflow_id}/test-run")
def test_run_workflow(workflow_id: int, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    wf = db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.workspace_id == auth.workspace.id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    execs = workflow_engine.execute_trigger(
        db=db,
        workspace_id=auth.workspace.id,
        trigger_type=wf.trigger_type,
        context={"severity": "SEV0", "title": f"Manual execution of {wf.name}"},
        entity_ref=f"manual-{wf.id}",
    )
    return {"executed": len(execs)}


@router.delete("/workflows/{workflow_id}")
def delete_workflow(workflow_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(Workflow).filter(Workflow.id == workflow_id, Workflow.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


# ---------------- Metrics Analytics ----------------


@router.get("/metrics")
def get_metrics(
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    team_id: Optional[int] = None,
    application_id: Optional[int] = None,
    service_id: Optional[int] = None,
    scope: str = "production",  # production | simulation | all
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    q = db.query(Incident).filter(Incident.workspace_id == ws_id)
    if scope == "production":
        q = q.filter(Incident.is_simulation.is_(False))
    elif scope == "simulation":
        q = q.filter(Incident.is_simulation.is_(True))
    if team_id:
        q = q.filter(Incident.team_id == team_id)
    if application_id:
        q = q.filter(Incident.application_id == application_id)
    if service_id:
        q = q.filter(Incident.service_id == service_id)

    incs = q.all()
    if date_from:
        df = datetime.fromisoformat(date_from.replace("Z", "+00:00"))
        incs = [i for i in incs if _utc(i.created_at) >= df]
    if date_to:
        dt = datetime.fromisoformat(date_to.replace("Z", "+00:00"))
        incs = [i for i in incs if _utc(i.created_at) <= dt]

    inc_ids = {i.id for i in incs}
    total = len(incs)
    active = sum(1 for i in incs if i.status != "resolved")
    resolved = sum(1 for i in incs if i.status == "resolved")

    mttd_list, mtta_list, mttr_list = [], [], []
    sev_counts: Counter[str] = Counter()
    freq_by_day: Counter[str] = Counter()
    svc_counts: Counter[int] = Counter()
    category_counts: Counter[str] = Counter()
    workload: Counter[int] = Counter()

    invs = db.query(Investigation).filter(Investigation.workspace_id == ws_id).all()
    inv_by_inc: dict[int, list[Investigation]] = defaultdict(list)
    for iv in invs:
        inv_by_inc[iv.incident_id].append(iv)

    mttr_with_history: list[float] = []
    mttr_without_history: list[float] = []
    incidents_with_matches = 0
    total_memories_retrieved = 0

    for i in incs:
        sev_counts[i.severity] += 1
        c = _utc(i.created_at)
        d = _utc(i.detected_at) or c
        a = _utc(i.acknowledged_at)
        r = _utc(i.resolved_at)
        if c:
            freq_by_day[c.strftime("%Y-%m-%d")] += 1
        if c and d:
            mttd_list.append(abs((d - c).total_seconds()) / 60.0)
        if d and a:
            mtta_list.append(max((a - d).total_seconds() / 60.0, 0.0))

        inc_invs = inv_by_inc.get(i.id, [])
        max_hits = max((len(iv.hindsight_memories_json or []) for iv in inc_invs), default=0)
        total_memories_retrieved += sum(len(iv.hindsight_memories_json or []) for iv in inc_invs)
        if max_hits > 0:
            incidents_with_matches += 1

        if d and r:
            mttr_val = max((r - d).total_seconds() / 60.0, 0.0)
            mttr_list.append(mttr_val)
            if max_hits > 0:
                mttr_with_history.append(mttr_val)
            else:
                mttr_without_history.append(mttr_val)
        if i.service_id:
            svc_counts[i.service_id] += 1
        if i.commander_id:
            workload[i.commander_id] += 1
        cat_key = i.title.split(":")[0].strip()[:60] if i.title else "Uncategorized"
        category_counts[cat_key] += 1

    recurring_services = sum(1 for _, cnt in svc_counts.items() if cnt > 1)
    recurrence_rate = round((recurring_services / len(svc_counts)) * 100.0, 1) if svc_counts else None

    alerts_q = db.query(Alert).filter(Alert.workspace_id == ws_id)
    if service_id:
        alerts_q = alerts_q.filter(Alert.service_id == service_id)
    alerts = alerts_q.all()

    att_q = db.query(ResolutionAttempt).filter(ResolutionAttempt.workspace_id == ws_id)
    if scope == "production":
        att_q = att_q.filter(ResolutionAttempt.is_simulation.is_(False))
    elif scope == "simulation":
        att_q = att_q.filter(ResolutionAttempt.is_simulation.is_(True))
    attempts = [a for a in att_q.all() if not inc_ids or a.incident_id in inc_ids]
    succ_attempts = sum(1 for a in attempts if a.outcome == "succeeded")
    fail_attempts = sum(1 for a in attempts if a.outcome == "failed")
    inc_attempts = sum(1 for a in attempts if a.outcome == "inconclusive")

    runbooks = db.query(Runbook).filter(Runbook.workspace_id == ws_id).all()
    ret_q = db.query(Retrospective).filter(Retrospective.workspace_id == ws_id)
    if scope == "production":
        ret_q = ret_q.filter(Retrospective.is_simulation.is_(False))
    elif scope == "simulation":
        ret_q = ret_q.filter(Retrospective.is_simulation.is_(True))
    retros = ret_q.all()
    retro_completed = sum(1 for rt in retros if rt.status == "completed")
    retro_retained = sum(1 for rt in retros if rt.hindsight_retained)
    retro_rate = round((retro_completed / len(retros)) * 100.0, 1) if retros else None

    avg_with = round(sum(mttr_with_history) / len(mttr_with_history), 1) if mttr_with_history else None
    avg_without = round(sum(mttr_without_history) / len(mttr_without_history), 1) if mttr_without_history else None
    sim_count = db.query(Incident).filter(Incident.workspace_id == ws_id, Incident.is_simulation.is_(True)).count()
    prod_count = db.query(Incident).filter(Incident.workspace_id == ws_id, Incident.is_simulation.is_(False)).count()

    users = {u.id: u.name for u in db.query(User).all()}
    services = {s.id: s.name for s in db.query(Service).filter(Service.workspace_id == ws_id).all()}

    return {
        "scope": scope,
        "counts_by_mode": {"production": prod_count, "simulation": sim_count},
        "kpis": {
            "total_incidents": total,
            "active_incidents": active,
            "resolved_incidents": resolved,
            "mttd_minutes": round(sum(mttd_list) / len(mttd_list), 1) if mttd_list else None,
            "mtta_minutes": round(sum(mtta_list) / len(mtta_list), 1) if mtta_list else None,
            "mttr_minutes": round(sum(mttr_list) / len(mttr_list), 1) if mttr_list else None,
            "recurrence_rate_pct": recurrence_rate,
            "alert_volume": len(alerts),
            "historical_memories_retrieved": total_memories_retrieved,
            "incidents_with_historical_matches": incidents_with_matches,
            "successful_attempts": succ_attempts,
            "failed_attempts": fail_attempts,
            "inconclusive_attempts": inc_attempts,
            "retrospective_completion_rate_pct": retro_rate,
            "retrospectives_approved_retained": retro_retained,
        },
        "resolution_time_comparison": {
            "with_hindsight_mttr_minutes": avg_with,
            "with_hindsight_samples": len(mttr_with_history),
            "without_hindsight_mttr_minutes": avg_without,
            "without_hindsight_samples": len(mttr_without_history),
            "sufficient_data": avg_with is not None and avg_without is not None,
        },
        "repeated_categories": [
            {"category": cat, "count": cnt}
            for cat, cnt in category_counts.most_common(6)
            if cnt > 1
        ],
        "severity_distribution": [{"severity": k, "count": v} for k, v in sorted(sev_counts.items())],
        "incident_frequency": [{"date": d, "count": c} for d, c in sorted(freq_by_day.items())],
        "responder_workload": [{"responder": users.get(uid, f"User #{uid}"), "incidents": cnt} for uid, cnt in workload.items()],
        "incidents_by_service": [{"service": services.get(sid, f"Service #{sid}"), "count": cnt} for sid, cnt in svc_counts.items()],
        "runbook_effectiveness": [
            {
                "code": rb.code,
                "title": rb.title,
                "success_count": rb.success_count,
                "failure_count": rb.failure_count,
                "sample_count": rb.success_count + rb.failure_count,
                "effectiveness_pct": (
                    round((rb.success_count / (rb.success_count + rb.failure_count)) * 100.0, 1)
                    if (rb.success_count + rb.failure_count) > 0
                    else None
                ),
            }
            for rb in runbooks
        ],
    }


# ---------------- Settings & Integration Configuration (Masked Secrets) ----------------


@router.get("/settings")
def get_settings_overview(
    probe: bool = Query(True),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    configs = db.query(IntegrationConfig).filter(IntegrationConfig.workspace_id == ws_id).all()
    cfg_map = {c.provider: c for c in configs}

    live_status = {
        "hindsight": hindsight_service.get_status(db, ws_id, probe=probe),
        "groq": groq_service.get_status(db, ws_id, probe=probe),
        "sentry": monitoring_service.get_sentry_status(db, ws_id, probe=probe),
        "otel": monitoring_service.get_otel_status(db, ws_id),
        "twilio": twilio_voice_service.get_status(probe=probe),
    }

    def masked_entry(provider: str, secret_keys: list[str]) -> dict:
        row = cfg_map.get(provider)
        raw = dict(row.config_json or {}) if row else {}
        safe = {}
        for k, v in raw.items():
            if k in secret_keys and v:
                safe[k] = mask_secret(str(v))
                safe[f"{k}_set"] = True
            else:
                safe[k] = v
        ls = live_status.get(provider)
        if provider == "groq" and ls:
            safe["model"] = ls.get("model")
        return {
            "provider": provider,
            "enabled": ls["connected"] if ls else (row.enabled if row else False),
            "status": ls["status"] if ls else (row.status if row else "not_connected"),
            "source": ls.get("source", "not_configured") if ls else ("workspace_db" if row else "not_configured"),
            "last_error": ls["error"] if ls else (row.last_error if row else ""),
            "config": safe,
        }

    sevs = db.query(SeverityDefinition).filter(SeverityDefinition.workspace_id == ws_id).all()
    audits = (
        db.query(AuditLog)
        .filter(AuditLog.workspace_id == ws_id)
        .order_by(AuditLog.created_at.desc())
        .limit(40)
        .all()
    )

    return {
        "workspace": {
            "id": auth.workspace.id,
            "name": auth.workspace.name,
            "timezone": auth.workspace.timezone,
            "settings": auth.workspace.settings_json,
        },
        "config_authority": "backend/.env",
        "live_status": live_status,
        "integrations": {
            "hindsight": masked_entry("hindsight", ["api_key"]),
            "groq": masked_entry("groq", ["api_key"]),
            "sentry": masked_entry("sentry", ["auth_token", "client_secret"]),
            "otel": masked_entry("otel", ["ingest_token"]),
            "twilio": masked_entry("twilio", ["auth_token"]),
        },
        "severities": [
            {
                "id": s.id,
                "code": s.code,
                "label": s.label,
                "description": s.description,
                "color": s.color,
                "ack_sla_minutes": s.ack_sla_minutes,
            }
            for s in sevs
        ],
        "audit_logs": [
            {
                "id": a.id,
                "actor": a.actor_email,
                "action": a.action,
                "resource_type": a.resource_type,
                "resource_id": a.resource_id,
                "detail": a.detail,
                "created_at": a.created_at.isoformat(),
            }
            for a in audits
        ],
    }


class WorkspaceSettingsIn(BaseModel):
    name: str
    timezone: str = "UTC"
    settings: dict = {}


@router.put("/settings/workspace")
def update_workspace_settings(
    payload: WorkspaceSettingsIn,
    auth: AuthContext = Depends(require_admin),
    db: Session = Depends(get_db),
):
    auth.workspace.name = payload.name.strip()
    auth.workspace.timezone = payload.timezone
    auth.workspace.settings_json = payload.settings
    record_audit(db, auth.workspace.id, auth.user, "workspace.update", "workspace", auth.workspace.id)
    db.commit()
    return {"ok": True}


class IntegrationUpdateIn(BaseModel):
    enabled: bool = True
    config: dict = {}


@router.put("/settings/integrations/{provider}")
def update_integration(
    provider: str,
    payload: IntegrationUpdateIn,
    auth: AuthContext = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    row = (
        db.query(IntegrationConfig)
        .filter(IntegrationConfig.workspace_id == ws_id, IntegrationConfig.provider == provider)
        .first()
    )
    if not row:
        row = IntegrationConfig(workspace_id=ws_id, provider=provider, config_json={})
        db.add(row)

    merged = dict(row.config_json or {})
    for k, v in payload.config.items():
        # Do not overwrite existing secret with masked placeholder
        if isinstance(v, str) and v.startswith("••••"):
            continue
        merged[k] = v

    row.enabled = payload.enabled
    row.config_json = merged
    row.last_checked_at = datetime.now(timezone.utc)
    db.commit()

    # Probe live connection using backend/.env authoritative resolution
    if provider == "hindsight":
        status_res = hindsight_service.get_status(db, ws_id, probe=True)
    elif provider == "groq":
        status_res = groq_service.get_status(db, ws_id, probe=True)
    elif provider == "sentry":
        status_res = monitoring_service.get_sentry_status(db, ws_id, probe=True)
    elif provider == "otel":
        status_res = monitoring_service.get_otel_status(db, ws_id)
    elif provider in {"slack", "smtp", "twilio"}:
        raise HTTPException(status_code=400, detail=f"Integration provider '{provider}' is disabled.")
    else:
        status_res = {"status": "configured" if payload.enabled else "not_connected", "error": ""}

    row.status = status_res.get("status", "not_connected")
    row.last_error = status_res.get("error", "")
    record_audit(db, ws_id, auth.user, f"integration.update.{provider}", "integration", provider, row.status)
    db.commit()
    return {"ok": True, "status": row.status, "error": row.last_error, "live": status_res}


@router.post("/settings/integrations/{provider}/test")
def test_integration_connection(
    provider: str,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    if provider == "hindsight":
        res = hindsight_service.get_status(db, ws_id, probe=True)
    elif provider == "groq":
        res = groq_service.get_status(db, ws_id, probe=True)
    elif provider == "sentry":
        res = monitoring_service.get_sentry_status(db, ws_id, probe=True)
    elif provider == "otel":
        res = monitoring_service.get_otel_status(db, ws_id)
    elif provider == "twilio":
        res = twilio_voice_service.get_status(probe=True)
    else:
        raise HTTPException(status_code=404, detail=f"Unsupported or disabled integration provider: {provider}")

    row = (
        db.query(IntegrationConfig)
        .filter(IntegrationConfig.workspace_id == ws_id, IntegrationConfig.provider == provider)
        .first()
    )
    if row:
        row.status = res.get("status", "not_connected")
        row.last_error = res.get("error", "")
        row.last_checked_at = datetime.now(timezone.utc)
        db.commit()

    return res


class SeverityIn(BaseModel):
    code: str
    label: str
    description: str = ""
    color: str = "#6d55bd"
    ack_sla_minutes: int = 15


@router.put("/settings/severities/{sev_id}")
def update_severity(
    sev_id: int,
    payload: SeverityIn,
    auth: AuthContext = Depends(require_admin),
    db: Session = Depends(get_db),
):
    s = (
        db.query(SeverityDefinition)
        .filter(SeverityDefinition.id == sev_id, SeverityDefinition.workspace_id == auth.workspace.id)
        .first()
    )
    if not s:
        raise HTTPException(status_code=404, detail="Severity not found")
    s.label = payload.label
    s.description = payload.description
    s.color = payload.color
    s.ack_sla_minutes = payload.ack_sla_minutes
    db.commit()
    return {"ok": True}
