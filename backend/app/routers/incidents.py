from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, record_audit, require_responder
from app.database import get_db
from app.models import (
    Alert,
    Application,
    ApprovalRequest,
    CallRecord,
    DeveloperNote,
    EscalationJob,
    HindsightMemoryRef,
    Incident,
    IncidentEvent,
    Investigation,
    ResolutionAttempt,
    Retrospective,
    Runbook,
    Service,
    SeverityDefinition,
    Team,
    User,
)
from app.services.groq_service import groq_service
from app.services.hindsight_service import hindsight_service
from app.services.incident_engine import incident_engine
from app.services.workflow_engine import workflow_engine
from app.ws_manager import ws_manager

router = APIRouter(prefix="/api/incidents", tags=["incidents"])


def _serialize_incident(
    inc: Incident,
    svcs: dict[int, Service],
    teams: dict[int, Team],
    users: dict[int, User],
) -> dict:
    now = datetime.now(timezone.utc)
    start = inc.detected_at or inc.created_at or now
    if start.tzinfo is None:
        start = start.replace(tzinfo=timezone.utc)
    end = inc.resolved_at or now
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    dur_mins = max(int((end - start).total_seconds() // 60), 0)

    svc = svcs.get(inc.service_id) if inc.service_id else None
    tm = teams.get(inc.team_id) if inc.team_id else None
    cmd = users.get(inc.commander_id) if inc.commander_id else None
    app_id = inc.application_id or (svc.application_id if svc else None)

    return {
        "id": inc.id,
        "incident_key": inc.incident_key,
        "title": inc.title,
        "description": inc.description,
        "severity": inc.severity,
        "status": inc.status,
        "source": inc.source,
        "service_id": inc.service_id,
        "service_name": svc.name if svc else None,
        "application_id": app_id,
        "application_name": None,
        "team_id": inc.team_id,
        "team_name": tm.name if tm else None,
        "environment": inc.environment,
        "commander_id": inc.commander_id,
        "commander_name": cmd.name if cmd else None,
        "responder_ids": inc.responder_ids_json or [],
        "error_message": inc.error_message,
        "stack_trace": inc.stack_trace,
        "recovery_verified": inc.recovery_verified,
        "recovery_verification_detail": inc.recovery_verification_detail,
        "resolution_summary": inc.resolution_summary,
        "confirmed_root_cause": inc.confirmed_root_cause or "",
        "root_cause_verified_by": inc.root_cause_verified_by or "",
        "is_simulation": bool(inc.is_simulation),
        "duration_minutes": dur_mins,
        "detected_at": start.isoformat(),
        "acknowledged_at": inc.acknowledged_at.isoformat() if inc.acknowledged_at else None,
        "mitigated_at": inc.mitigated_at.isoformat() if inc.mitigated_at else None,
        "resolved_at": inc.resolved_at.isoformat() if inc.resolved_at else None,
        "created_at": inc.created_at.isoformat(),
    }


@router.get("/severities")
def list_severities(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(SeverityDefinition).filter(SeverityDefinition.workspace_id == auth.workspace.id).all()
    return [
        {
            "id": r.id,
            "code": r.code,
            "label": r.label,
            "description": r.description,
            "color": r.color,
            "ack_sla_minutes": r.ack_sla_minutes,
        }
        for r in rows
    ]


@router.get("")
def list_incidents(
    status: str = "all",
    severity: str = "all",
    service_id: Optional[int] = None,
    team_id: Optional[int] = None,
    search: str = "",
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    q = db.query(Incident).filter(Incident.workspace_id == ws_id)
    if status != "all":
        if status == "open":
            q = q.filter(Incident.status.in_(["active", "investigating", "mitigated"]))
        else:
            q = q.filter(Incident.status == status)
    if severity != "all":
        q = q.filter(Incident.severity == severity)
    if service_id:
        q = q.filter(Incident.service_id == service_id)
    if team_id:
        q = q.filter(Incident.team_id == team_id)

    rows = q.order_by(Incident.created_at.desc()).all()
    if search.strip():
        s = search.strip().lower()
        rows = [
            i for i in rows
            if s in i.title.lower() or s in i.incident_key.lower() or s in (i.description or "").lower()
        ]
    if date_from:
        df = datetime.fromisoformat(date_from.replace("Z", "+00:00"))
        rows = [i for i in rows if (i.created_at.replace(tzinfo=timezone.utc) if i.created_at.tzinfo is None else i.created_at) >= df]
    if date_to:
        dt = datetime.fromisoformat(date_to.replace("Z", "+00:00"))
        rows = [i for i in rows if (i.created_at.replace(tzinfo=timezone.utc) if i.created_at.tzinfo is None else i.created_at) <= dt]

    svcs = {s.id: s for s in db.query(Service).filter(Service.workspace_id == ws_id).all()}
    apps = {a.id: a for a in db.query(Application).filter(Application.workspace_id == ws_id).all()}
    teams = {t.id: t for t in db.query(Team).filter(Team.workspace_id == ws_id).all()}
    users = {u.id: u for u in db.query(User).all()}
    out = []
    for i in rows:
        item = _serialize_incident(i, svcs, teams, users)
        ap = apps.get(item["application_id"]) if item.get("application_id") else None
        item["application_name"] = ap.name.strip() if ap else None
        out.append(item)
    return out


class IncidentCreateIn(BaseModel):
    title: str
    description: str = ""
    severity: str = "SEV2"
    service_id: Optional[int] = None
    application_id: Optional[int] = None
    environment: str = "production"
    commander_id: Optional[int] = None
    error_message: str = ""
    stack_trace: str = ""
    auto_investigate: bool = True
    is_simulation: bool = False


@router.post("")
def create_incident(
    payload: IncidentCreateIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    if payload.application_id is not None:
        app_ok = db.query(Application).filter(Application.id == payload.application_id, Application.workspace_id == ws_id).first()
        if not app_ok:
            raise HTTPException(status_code=404, detail="Application not found in workspace")
    inc = incident_engine.create_incident(
        db=db,
        workspace_id=ws_id,
        title=payload.title,
        description=payload.description,
        severity=payload.severity,
        source="manual",
        service_id=payload.service_id,
        application_id=payload.application_id,
        environment=payload.environment,
        commander_id=payload.commander_id or auth.user.id,
        error_message=payload.error_message,
        stack_trace=payload.stack_trace,
        actor_name=auth.user.name,
        auto_investigate=payload.auto_investigate,
        is_simulation=payload.is_simulation,
    )
    record_audit(db, auth.workspace.id, auth.user, "incident.create", "incident", inc.incident_key, inc.title)
    db.commit()
    return {"id": inc.id, "incident_key": inc.incident_key}


@router.get("/{incident_id}")
def get_incident_detail(
    incident_id: int,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    svcs = {s.id: s for s in db.query(Service).filter(Service.workspace_id == ws_id).all()}
    apps = {a.id: a for a in db.query(Application).filter(Application.workspace_id == ws_id).all()}
    teams = {t.id: t for t in db.query(Team).filter(Team.workspace_id == ws_id).all()}
    users = {u.id: u for u in db.query(User).all()}
    base = _serialize_incident(inc, svcs, teams, users)
    ap = apps.get(base["application_id"]) if base.get("application_id") else None
    base["application_name"] = ap.name.strip() if ap else None

    events = (
        db.query(IncidentEvent)
        .filter(IncidentEvent.incident_id == inc.id)
        .order_by(IncidentEvent.created_at.asc())
        .all()
    )
    alerts = db.query(Alert).filter(Alert.incident_id == inc.id).all()
    invs = (
        db.query(Investigation)
        .filter(Investigation.incident_id == inc.id)
        .order_by(Investigation.created_at.desc())
        .all()
    )
    attempts = (
        db.query(ResolutionAttempt)
        .filter(ResolutionAttempt.incident_id == inc.id)
        .order_by(ResolutionAttempt.created_at.desc())
        .all()
    )
    approvals = (
        db.query(ApprovalRequest)
        .filter(ApprovalRequest.incident_id == inc.id)
        .order_by(ApprovalRequest.created_at.asc())
        .all()
    )
    notes = (
        db.query(DeveloperNote)
        .filter(DeveloperNote.incident_id == inc.id)
        .order_by(DeveloperNote.created_at.asc())
        .all()
    )
    retro = db.query(Retrospective).filter(Retrospective.incident_id == inc.id).first()
    call_rows = (
        db.query(CallRecord)
        .filter(CallRecord.incident_id == inc.id, CallRecord.workspace_id == ws_id)
        .order_by(CallRecord.initiated_at.desc())
        .all()
    )
    esc_jobs = (
        db.query(EscalationJob)
        .filter(EscalationJob.incident_id == inc.id, EscalationJob.workspace_id == ws_id)
        .order_by(EscalationJob.created_at.desc())
        .all()
    )

    base.update(
        {
            "timeline": [
                {
                    "id": e.id,
                    "event_type": e.event_type,
                    "actor_name": e.actor_name,
                    "title": e.title,
                    "detail": e.detail,
                    "created_at": e.created_at.isoformat(),
                }
                for e in events
            ],
            "related_alerts": [
                {
                    "id": a.id,
                    "alert_key": a.alert_key,
                    "title": a.title,
                    "source": a.source,
                    "urgency": a.urgency,
                    "status": a.status,
                    "occurrence_count": a.occurrence_count,
                    "error_message": a.error_message,
                    "stack_trace": a.stack_trace,
                }
                for a in alerts
            ],
            "investigations": [
                {
                    "id": iv.id,
                    "status": iv.status,
                    "provider_model": iv.provider_model,
                    "hindsight_bank_id": iv.hindsight_bank_id,
                    "hindsight_status": iv.hindsight_status,
                    "hindsight_error": iv.hindsight_error or "",
                    "hindsight_memories": iv.hindsight_memories_json or [],
                    "hindsight_reflection": iv.hindsight_reflection,
                    "rag_runbooks": iv.rag_runbooks_json or [],
                    "suspected_root_causes": iv.suspected_root_causes_json or [],
                    "confirmed_root_cause": iv.confirmed_root_cause,
                    "hypotheses": iv.hypotheses_json or [],
                    "recommendations": iv.recommendations_json or [],
                    "supporting_evidence": iv.supporting_evidence_json or [],
                    "error_detail": iv.error_detail,
                    "created_at": iv.created_at.isoformat(),
                }
                for iv in invs
            ],
            "resolution_attempts": [
                {
                    "id": at.id,
                    "runbook_id": at.runbook_id,
                    "title": at.title,
                    "steps_taken": at.steps_taken,
                    "outcome": at.outcome,
                    "verified_outcome": at.verified_outcome,
                    "applied_by": at.applied_by,
                    "hindsight_retained": at.hindsight_retained,
                    "hindsight_memory_id": at.hindsight_memory_id,
                    "created_at": at.created_at.isoformat(),
                }
                for at in attempts
            ],
            "approvals": [
                {
                    "id": ap.id,
                    "action_type": ap.action_type,
                    "title": ap.title,
                    "description": ap.description,
                    "runbook_id": ap.runbook_id,
                    "status": ap.status,
                    "requested_by": ap.requested_by,
                    "decided_by": ap.decided_by,
                    "decision_note": ap.decision_note,
                    "execution_status": ap.execution_status or "not_executed",
                    "execution_notes": ap.execution_notes or "",
                    "executed_by": ap.executed_by,
                    "executed_at": ap.executed_at.isoformat() if ap.executed_at else None,
                    "created_at": ap.created_at.isoformat(),
                    "decided_at": ap.decided_at.isoformat() if ap.decided_at else None,
                }
                for ap in approvals
            ],
            "call_records": [
                {
                    "id": cr.id,
                    "responder_id": cr.responder_id,
                    "responder_name": users.get(cr.responder_id).name if cr.responder_id and cr.responder_id in users else "Responder",
                    "twilio_call_sid": cr.twilio_call_sid,
                    "to_number_masked": cr.to_number_masked,
                    "call_status": cr.call_status,
                    "call_duration_seconds": cr.call_duration_seconds,
                    "acknowledged": cr.acknowledged,
                    "acknowledged_at": cr.acknowledged_at.isoformat() if cr.acknowledged_at else None,
                    "escalation_reason": cr.escalation_reason,
                    "error_detail": cr.error_detail,
                    "initiated_at": cr.initiated_at.isoformat(),
                    "completed_at": cr.completed_at.isoformat() if cr.completed_at else None,
                }
                for cr in call_rows
            ],
            "escalation_jobs": [
                {
                    "id": ej.id,
                    "policy_id": ej.policy_id,
                    "current_step_order": ej.current_step_order,
                    "status": ej.status,
                    "next_run_at": ej.next_run_at.isoformat() if ej.next_run_at else None,
                    "last_error": ej.last_error or "",
                }
                for ej in esc_jobs
            ],
            "developer_notes": [
                {
                    "id": n.id,
                    "author_name": n.author_name,
                    "author_role": n.author_role,
                    "content": n.content,
                    "citations": n.citations_json or [],
                    "created_at": n.created_at.isoformat(),
                }
                for n in notes
            ],
            "retrospective": {
                "id": retro.id,
                "status": retro.status,
                "title": retro.title,
                "summary": retro.summary,
                "lessons_learned": retro.lessons_learned,
                "hindsight_retained": retro.hindsight_retained,
            }
            if retro
            else None,
        }
    )
    return base


class IncidentUpdateIn(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    severity: Optional[str] = None
    status: Optional[str] = None
    commander_id: Optional[int] = None
    service_id: Optional[int] = None
    resolution_summary: Optional[str] = None


@router.put("/{incident_id}")
def update_incident(
    incident_id: int,
    payload: IncidentUpdateIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    now = datetime.now(timezone.utc)
    changes = []
    if payload.title is not None:
        inc.title = payload.title
    if payload.description is not None:
        inc.description = payload.description
    if payload.service_id is not None:
        inc.service_id = payload.service_id
    if payload.commander_id is not None:
        inc.commander_id = payload.commander_id
        changes.append("Updated commander")
    if payload.resolution_summary is not None:
        inc.resolution_summary = payload.resolution_summary

    if payload.severity and payload.severity != inc.severity:
        old_sev = inc.severity
        inc.severity = payload.severity
        changes.append(f"Severity {old_sev} -> {payload.severity}")
        workflow_engine.execute_trigger(
            db, ws_id, "severity_changed",
            {"incident_id": inc.id, "severity": inc.severity, "title": inc.title},
            inc.incident_key,
        )

    if payload.status and payload.status != inc.status:
        old_st = inc.status
        inc.status = payload.status
        changes.append(f"Status {old_st} -> {payload.status}")
        if payload.status == "mitigated" and not inc.mitigated_at:
            inc.mitigated_at = now
        if payload.status == "resolved":
            inc.resolved_at = now
            db.query(EscalationJob).filter(EscalationJob.incident_id == inc.id, EscalationJob.status == "active").update({"status": "resolved"})
            workflow_engine.execute_trigger(
                db, ws_id, "incident_resolved",
                {"incident_id": inc.id, "severity": inc.severity, "title": inc.title},
                inc.incident_key,
            )

    if changes:
        db.add(
            IncidentEvent(
                workspace_id=ws_id,
                incident_id=inc.id,
                event_type="updated",
                actor_name=auth.user.name,
                title="; ".join(changes),
            )
        )
    record_audit(db, ws_id, auth.user, "incident.update", "incident", inc.incident_key, "; ".join(changes))
    db.commit()
    ws_manager.broadcast_sync(f"ws:{ws_id}", {"type": "incident_updated", "incident_id": inc.id})
    ws_manager.broadcast_sync(f"incident:{inc.id}", {"type": "incident_updated", "incident_id": inc.id})
    return {"ok": True}


@router.post("/{incident_id}/acknowledge")
def acknowledge_incident(
    incident_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == auth.workspace.id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    inc.acknowledged_at = datetime.now(timezone.utc)
    if not inc.commander_id:
        inc.commander_id = auth.user.id
    db.query(EscalationJob).filter(EscalationJob.incident_id == inc.id, EscalationJob.status == "active").update({"status": "acknowledged"})
    db.add(
        IncidentEvent(
            workspace_id=auth.workspace.id,
            incident_id=inc.id,
            event_type="acknowledged",
            actor_name=auth.user.name,
            title="Incident acknowledged",
        )
    )
    db.commit()
    ws_manager.broadcast_sync(f"incident:{inc.id}", {"type": "incident_updated", "incident_id": inc.id})
    return {"ok": True}


@router.post("/{incident_id}/investigate")
def run_investigation(
    incident_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == auth.workspace.id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    inv = incident_engine.run_ai_investigation(db, auth.workspace.id, inc)
    return {"id": inv.id, "status": inv.status, "error_detail": inv.error_detail}


class ResolutionAttemptIn(BaseModel):
    title: str
    steps_taken: str
    outcome: str  # succeeded | failed
    runbook_id: Optional[int] = None


@router.post("/{incident_id}/attempts")
def add_resolution_attempt(
    incident_id: int,
    payload: ResolutionAttemptIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == auth.workspace.id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    att = incident_engine.record_resolution_attempt(
        db=db,
        workspace_id=auth.workspace.id,
        incident=inc,
        title=payload.title,
        steps_taken=payload.steps_taken,
        outcome=payload.outcome,
        applied_by=auth.user.name,
        runbook_id=payload.runbook_id,
    )
    return {"id": att.id, "hindsight_retained": att.hindsight_retained, "verified_outcome": att.verified_outcome, "hindsight_memory_id": att.hindsight_memory_id}


@router.post("/{incident_id}/attempts/{attempt_id}/retry-retain")
def retry_attempt_retain_route(
    incident_id: int,
    attempt_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    att = db.query(ResolutionAttempt).filter(ResolutionAttempt.id == attempt_id, ResolutionAttempt.incident_id == incident_id, ResolutionAttempt.workspace_id == ws_id).first()
    if not inc or not att:
        raise HTTPException(status_code=404, detail="Attempt or incident not found")
    ret = incident_engine.retry_attempt_retain(db, ws_id, inc, att)
    return {"ok": ret.get("ok"), "hindsight_retained": att.hindsight_retained, "hindsight_memory_id": att.hindsight_memory_id, "retain": ret}


class ApprovalDecisionIn(BaseModel):
    decision: str  # approved | rejected
    decision_note: str = ""


class ApprovalExecutionIn(BaseModel):
    outcome: str  # succeeded | failed | inconclusive
    execution_notes: str = ""
    runbook_id: Optional[int] = None


class ConfirmRootCauseIn(BaseModel):
    confirmed_root_cause: str


class ClassifyIncidentIn(BaseModel):
    is_simulation: bool


@router.post("/{incident_id}/classify")
def classify_incident(
    incident_id: int,
    payload: ClassifyIncidentIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    inc.is_simulation = payload.is_simulation
    db.query(Investigation).filter(Investigation.incident_id == inc.id).update({"is_simulation": payload.is_simulation})
    db.query(ResolutionAttempt).filter(ResolutionAttempt.incident_id == inc.id).update({"is_simulation": payload.is_simulation})
    db.query(Retrospective).filter(Retrospective.incident_id == inc.id).update({"is_simulation": payload.is_simulation})
    db.query(HindsightMemoryRef).filter(HindsightMemoryRef.incident_id == inc.id).update({"is_simulation": payload.is_simulation})
    db.add(
        IncidentEvent(
            workspace_id=ws_id,
            incident_id=inc.id,
            event_type="classified",
            actor_name=auth.user.name,
            title=f"Incident classified as {'simulation' if payload.is_simulation else 'production'}",
        )
    )
    db.commit()
    return {"ok": True, "is_simulation": inc.is_simulation}


@router.post("/{incident_id}/confirm-root-cause")
def confirm_incident_root_cause(
    incident_id: int,
    payload: ConfirmRootCauseIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    rc = payload.confirmed_root_cause.strip()
    if not rc:
        raise HTTPException(status_code=400, detail="Confirmed root cause cannot be empty.")
    inc.confirmed_root_cause = rc
    inc.root_cause_verified_by = auth.user.name
    inv = db.query(Investigation).filter(Investigation.incident_id == inc.id).order_by(Investigation.created_at.desc()).first()
    if inv:
        inv.confirmed_root_cause = rc
    retro = db.query(Retrospective).filter(Retrospective.incident_id == inc.id).first()
    if retro:
        retro.root_cause = rc
        retro.root_cause_status = "CONFIRMED"
    db.add(
        IncidentEvent(
            workspace_id=ws_id,
            incident_id=inc.id,
            event_type="root_cause_confirmed",
            actor_name=auth.user.name,
            title="Verified root cause recorded",
            detail=rc,
        )
    )
    db.commit()
    ws_manager.broadcast_sync(f"incident:{inc.id}", {"type": "incident_updated", "incident_id": inc.id})
    return {"ok": True, "confirmed_root_cause": rc, "verified_by": auth.user.name}


@router.post("/{incident_id}/approvals/{approval_id}/decide")
def decide_approval(
    incident_id: int,
    approval_id: int,
    payload: ApprovalDecisionIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    apr = db.query(ApprovalRequest).filter(ApprovalRequest.id == approval_id, ApprovalRequest.incident_id == incident_id).first()
    if not inc or not apr:
        raise HTTPException(status_code=404, detail="Approval not found")
    if payload.decision not in {"approved", "rejected"}:
        raise HTTPException(status_code=400, detail="Decision must be 'approved' or 'rejected'")

    apr.status = payload.decision
    apr.decided_by = auth.user.name
    apr.decision_note = payload.decision_note
    apr.decided_at = datetime.now(timezone.utc)
    if payload.decision == "approved":
        apr.execution_status = "not_executed"

    db.add(
        IncidentEvent(
            workspace_id=ws_id,
            incident_id=inc.id,
            event_type=f"approval_{payload.decision}",
            actor_name=auth.user.name,
            title=f"{'Approved' if payload.decision == 'approved' else 'Rejected'} proposed action: {apr.title}",
            detail=payload.decision_note or ("Pending manual execution and outcome verification." if payload.decision == "approved" else ""),
        )
    )
    db.commit()
    ws_manager.broadcast_sync(f"incident:{inc.id}", {"type": "incident_updated", "incident_id": inc.id})
    return {"ok": True, "status": apr.status, "execution_status": apr.execution_status}


@router.post("/{incident_id}/approvals/{approval_id}/record-execution")
def record_approval_execution(
    incident_id: int,
    approval_id: int,
    payload: ApprovalExecutionIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    apr = db.query(ApprovalRequest).filter(ApprovalRequest.id == approval_id, ApprovalRequest.incident_id == incident_id).first()
    if not inc or not apr:
        raise HTTPException(status_code=404, detail="Approval not found")
    if apr.status not in {"approved", "executed"}:
        raise HTTPException(status_code=400, detail="Action must be approved before recording execution outcome.")
    if payload.outcome not in {"succeeded", "failed", "inconclusive"}:
        raise HTTPException(status_code=400, detail="Outcome must be succeeded, failed, or inconclusive.")
    if not payload.execution_notes.strip():
        raise HTTPException(status_code=400, detail="Execution details / evidence notes are required.")

    apr.status = "executed"
    apr.execution_status = payload.outcome
    apr.execution_notes = payload.execution_notes.strip()
    apr.executed_by = auth.user.name
    apr.executed_at = datetime.now(timezone.utc)

    att = incident_engine.record_resolution_attempt(
        db=db,
        workspace_id=ws_id,
        incident=inc,
        title=apr.title,
        steps_taken=f"{apr.description} | Execution evidence: {payload.execution_notes.strip()}",
        outcome=payload.outcome,
        applied_by=auth.user.name,
        runbook_id=payload.runbook_id or apr.runbook_id,
    )
    ws_manager.broadcast_sync(f"incident:{inc.id}", {"type": "incident_updated", "incident_id": inc.id})
    return {"ok": True, "execution_status": apr.execution_status, "attempt_id": att.id, "verified_outcome": att.verified_outcome, "hindsight_retained": att.hindsight_retained}


class NoteIn(BaseModel):
    content: str


@router.post("/{incident_id}/notes")
def add_note(
    incident_id: int,
    payload: NoteIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    note = DeveloperNote(
        workspace_id=ws_id,
        incident_id=inc.id,
        author_name=auth.user.name,
        author_role="developer",
        content=payload.content,
    )
    db.add(note)
    db.commit()

    if "@recallops" in payload.content.lower():
        app = db.query(Application).filter(Application.id == inc.application_id).first() if inc.application_id else None
        svc = db.query(Service).filter(Service.id == inc.service_id).first() if inc.service_id else None
        bank_id = hindsight_service.bank_id_for_app(ws_id, app, svc.slug if svc else "general")
        rec = hindsight_service.recall(db, ws_id, bank_id, f"{inc.title} {payload.content}", incident_id=inc.id)
        rbs = incident_engine.retrieve_rag_runbooks(db, ws_id, payload.content, inc.service_id)
        ans = groq_service.answer_agent_question(
            db=db,
            workspace_id=ws_id,
            question=payload.content,
            incident_records=[
                {
                    "incident_key": inc.incident_key,
                    "title": inc.title,
                    "severity": inc.severity,
                    "status": inc.status,
                    "error_message": inc.error_message,
                }
            ],
            hindsight_memories=rec.get("results", []),
            runbooks=rbs,
        )
        reply_text = ans["answer"] if ans["ok"] else f"Unable to query Groq AI: {ans['error']}"
        db.add(
            DeveloperNote(
                workspace_id=ws_id,
                incident_id=inc.id,
                author_name="RecallOps AI",
                author_role="agent",
                content=reply_text,
                citations_json=[m.get("id") for m in rec.get("results", [])[:3]],
            )
        )
        db.commit()

    ws_manager.broadcast_sync(f"incident:{inc.id}", {"type": "note_added", "incident_id": inc.id})
    return {"ok": True}


@router.post("/{incident_id}/verify-recovery")
def verify_recovery(
    incident_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == auth.workspace.id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    return incident_engine.verify_service_recovery(db, auth.workspace.id, inc)


@router.post("/{incident_id}/retrospective/generate")
def generate_retro(
    incident_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == auth.workspace.id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    due_days = int((auth.workspace.settings_json or {}).get("retrospective_due_days", 3))
    retro, err = incident_engine.generate_retrospective_draft(db, auth.workspace.id, inc, due_days)
    if err or not retro:
        raise HTTPException(status_code=400, detail=err or "Failed to generate retrospective")
    return {"id": retro.id, "title": retro.title, "status": retro.status}
