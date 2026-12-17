from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, record_audit, require_responder
from app.database import get_db
from app.models import (
    Application,
    DeveloperNote,
    FollowUpTask,
    Incident,
    Investigation,
    ResolutionAttempt,
    Retrospective,
    Service,
    User,
)
from app.services.hindsight_service import hindsight_service
from app.services.incident_engine import incident_engine
from app.services.workflow_engine import workflow_engine

router = APIRouter(prefix="/api/post-incident", tags=["post-incident"])


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


@router.get("/retrospectives")
def list_retrospectives(
    search: str = "",
    status: str = "all",
    severity: str = "all",
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    now = datetime.now(timezone.utc)
    retros = (
        db.query(Retrospective)
        .filter(Retrospective.workspace_id == ws_id)
        .order_by(Retrospective.created_at.desc())
        .all()
    )
    incs = {i.id: i for i in db.query(Incident).filter(Incident.workspace_id == ws_id).all()}
    users = {u.id: u.name for u in db.query(User).all()}

    overdue_count = 0
    incomplete_count = 0
    completion_hours: list[float] = []

    items = []
    for r in retros:
        inc = incs.get(r.incident_id)
        due = _utc(r.due_date)
        is_overdue = bool(r.status != "completed" and due and due < now)
        if r.status != "completed":
            incomplete_count += 1
        if is_overdue:
            overdue_count += 1
        if r.completed_at and r.created_at:
            hrs = (_utc(r.completed_at) - _utc(r.created_at)).total_seconds() / 3600.0
            completion_hours.append(max(hrs, 0.0))

        if status != "all" and r.status != status:
            continue
        if severity != "all" and (not inc or inc.severity != severity):
            continue
        if search.strip():
            s = search.strip().lower()
            if s not in r.title.lower() and not (inc and s in inc.incident_key.lower()):
                continue

        items.append(
            {
                "id": r.id,
                "incident_id": r.incident_id,
                "incident_key": inc.incident_key if inc else None,
                "incident_title": inc.title if inc else r.title,
                "incident_severity": inc.severity if inc else None,
                "incident_status": inc.status if inc else None,
                "incident_date": inc.created_at.isoformat() if inc else r.created_at.isoformat(),
                "title": r.title,
                "status": r.status,
                "is_overdue": is_overdue,
                "reviewer_id": r.reviewer_id,
                "reviewer_name": users.get(r.reviewer_id) if r.reviewer_id else None,
                "due_date": r.due_date.isoformat() if r.due_date else None,
                "completed_at": r.completed_at.isoformat() if r.completed_at else None,
                "summary": r.summary,
                "business_impact": r.business_impact,
                "technical_impact": r.technical_impact,
                "root_cause": r.root_cause,
                "root_cause_status": r.root_cause_status or "NEEDS_VERIFICATION",
                "timeline_summary": r.timeline_summary,
                "successful_steps": r.successful_steps_json or [],
                "failed_steps": r.failed_steps_json or [],
                "runbooks_used": r.runbooks_used_json or [],
                "what_went_well": r.what_went_well_json or [],
                "what_went_wrong": r.what_went_wrong_json or [],
                "lessons_learned": r.lessons_learned,
                "preventive_actions": r.preventive_actions_json or [],
                "hindsight_retained": r.hindsight_retained,
                "hindsight_memory_id": r.hindsight_memory_id,
                "is_simulation": bool(r.is_simulation),
            }
        )

    avg_completion_hours = round(sum(completion_hours) / len(completion_hours), 1) if completion_hours else None
    return {
        "summary": {
            "overdue_count": overdue_count,
            "incomplete_count": incomplete_count,
            "avg_completion_hours": avg_completion_hours,
        },
        "items": items,
    }


class RetroUpdateIn(BaseModel):
    title: Optional[str] = None
    summary: Optional[str] = None
    business_impact: Optional[str] = None
    technical_impact: Optional[str] = None
    root_cause: Optional[str] = None
    timeline_summary: Optional[str] = None
    successful_steps: Optional[list[str]] = None
    failed_steps: Optional[list[str]] = None
    runbooks_used: Optional[list[str]] = None
    what_went_well: Optional[list[str]] = None
    what_went_wrong: Optional[list[str]] = None
    lessons_learned: Optional[str] = None
    preventive_actions: Optional[list[dict]] = None
    verify_root_cause: Optional[bool] = None
    reviewer_id: Optional[int] = None
    due_date: Optional[str] = None


@router.put("/retrospectives/{retro_id}")
def update_retrospective(
    retro_id: int,
    payload: RetroUpdateIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    r = db.query(Retrospective).filter(Retrospective.id == retro_id, Retrospective.workspace_id == auth.workspace.id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Retrospective not found")
    for field in (
        "title", "summary", "business_impact", "technical_impact", "root_cause",
        "timeline_summary", "lessons_learned", "reviewer_id",
    ):
        val = getattr(payload, field)
        if val is not None:
            setattr(r, field, val)
    if payload.successful_steps is not None:
        r.successful_steps_json = payload.successful_steps
    if payload.failed_steps is not None:
        r.failed_steps_json = payload.failed_steps
    if payload.runbooks_used is not None:
        r.runbooks_used_json = payload.runbooks_used
    if payload.what_went_well is not None:
        r.what_went_well_json = payload.what_went_well
    if payload.what_went_wrong is not None:
        r.what_went_wrong_json = payload.what_went_wrong
    if payload.preventive_actions is not None:
        r.preventive_actions_json = payload.preventive_actions
    if payload.verify_root_cause and r.root_cause.strip():
        r.root_cause_status = "CONFIRMED"
        inc = db.query(Incident).filter(Incident.id == r.incident_id).first()
        if inc:
            inc.confirmed_root_cause = r.root_cause.strip()
            inc.root_cause_verified_by = auth.user.name
    if payload.due_date is not None:
        r.due_date = datetime.fromisoformat(payload.due_date.replace("Z", "+00:00")) if payload.due_date else None
    db.commit()
    return {"ok": True}


@router.post("/retrospectives/{retro_id}/approve")
def approve_and_retain_retrospective(
    retro_id: int,
    force: bool = False,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    r = db.query(Retrospective).filter(Retrospective.id == retro_id, Retrospective.workspace_id == ws_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Retrospective not found")

    missing = [
        lbl
        for lbl, val in (
            ("Summary", r.summary),
            ("Root Cause", r.root_cause),
            ("Business Impact", r.business_impact),
            ("Technical Impact", r.technical_impact),
            ("Lessons Learned", r.lessons_learned),
        )
        if not (val or "").strip()
    ]
    if missing:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot approve an incomplete retrospective. Missing required field(s): {', '.join(missing)}.",
        )

    inc = db.query(Incident).filter(Incident.id == r.incident_id, Incident.workspace_id == ws_id).first()
    svc = db.query(Service).filter(Service.id == inc.service_id, Service.workspace_id == ws_id).first() if (inc and inc.service_id) else None
    direct_app = (
        db.query(Application).filter(Application.id == inc.application_id, Application.workspace_id == ws_id).first()
        if (inc and inc.application_id)
        else None
    )
    bank_id, app = hindsight_service.resolve_incident_bank(db, ws_id, direct_app, svc)
    if inc and app and inc.application_id != app.id:
        inc.application_id = app.id

    # Prevent duplicate retention if already approved & retained unless explicitly forced
    if r.hindsight_retained and r.status == "completed" and not force:
        return {
            "ok": True,
            "already_retained": True,
            "hindsight_retain": {
                "ok": True,
                "status": "already_retained",
                "memory_id": r.hindsight_memory_id,
                "bank_id": bank_id,
            },
        }

    attempts = db.query(ResolutionAttempt).filter(ResolutionAttempt.incident_id == inc.id).all() if inc else []
    notes = (
        db.query(DeveloperNote)
        .filter(DeveloperNote.incident_id == inc.id, DeveloperNote.author_role == "developer")
        .all()
        if inc
        else []
    )
    failed_attempts = [f"{a.title}: {a.steps_taken}" for a in attempts if a.outcome == "failed"]
    successful_attempts = [
        f"{a.title}: {a.steps_taken} ({'health-verified' if a.verified_outcome else 'engineer-reported'})"
        for a in attempts
        if a.outcome == "succeeded"
    ]
    engineer_feedback = [f"{n.author_name}: {n.content}" for n in notes]

    dur_str = "unspecified"
    if inc and inc.detected_at and inc.resolved_at:
        d0 = inc.detected_at.replace(tzinfo=timezone.utc) if inc.detected_at.tzinfo is None else inc.detected_at
        d1 = inc.resolved_at.replace(tzinfo=timezone.utc) if inc.resolved_at.tzinfo is None else inc.resolved_at
        dur_str = f"{max(int((d1 - d0).total_seconds() // 60), 0)} minutes"

    preventive = [
        p.get("title", str(p)) if isinstance(p, dict) else str(p)
        for p in (r.preventive_actions_json or [])
    ]

    parts = [
        f"Verified Post-Mortem for {inc.incident_key if inc else r.id}: {inc.title if inc else r.title}",
        f"Application: {app.name.strip() if app else 'Unassigned'} | Service: {svc.name if svc else 'Unmapped'} | Severity: {inc.severity if inc else 'unknown'} | Environment: {inc.environment if inc else 'production'}",
        f"Detected: {inc.detected_at.isoformat() if (inc and inc.detected_at) else 'unknown'} | Resolved: {inc.resolved_at.isoformat() if (inc and inc.resolved_at) else 'unresolved'} | Duration: {dur_str}",
        f"Description: {inc.description}" if (inc and inc.description) else "",
        f"Error Message: {inc.error_message}" if (inc and inc.error_message) else "",
        f"Trace Excerpt: {inc.stack_trace[:800]}" if (inc and inc.stack_trace) else "",
        f"Verified Root Cause: {r.root_cause}" if r.root_cause else "Verified Root Cause: Not recorded",
        f"Resolution Summary: {inc.resolution_summary}" if (inc and inc.resolution_summary) else "",
        f"Resolution Outcome: {'recovery verified' if (inc and inc.recovery_verified) else (inc.status if inc else 'completed')}",
        f"Troubleshooting / Successful Steps: {'; '.join((r.successful_steps_json or []) + successful_attempts)}" if (r.successful_steps_json or successful_attempts) else "",
        f"Failed Resolution Attempts: {'; '.join((r.failed_steps_json or []) + failed_attempts)}" if (r.failed_steps_json or failed_attempts) else "",
        f"Runbooks Used: {', '.join(r.runbooks_used_json or [])}" if r.runbooks_used_json else "",
        f"Engineer Feedback: {' | '.join(engineer_feedback[:5])}" if engineer_feedback else "",
        f"Lessons Learned: {r.lessons_learned}" if r.lessons_learned else "",
        f"Preventive Actions: {'; '.join(preventive)}" if preventive else "",
    ]
    content = "\n".join([p for p in parts if p])

    doc_id = f"ws-{ws_id}-inc-{inc.id if inc else r.id}-retro-{r.id}"
    ret = hindsight_service.retain(
        db=db,
        workspace_id=ws_id,
        bank_id=bank_id,
        content=content,
        context="approved_retrospective",
        tags=["retrospective", "verified", svc.slug if svc else "general"],
        application_id=app.id if app else None,
        service_id=svc.id if svc else None,
        incident_id=inc.id if inc else None,
        verified_outcome=True,
        outcome_label="approved_retrospective",
        document_id=doc_id,
        metadata={
            "incident_key": inc.incident_key if inc else str(r.id),
            "severity": inc.severity if inc else "",
            "application": app.name.strip() if app else "unassigned",
            "service": svc.slug if svc else "general",
            "retrospective_id": str(r.id),
        },
        app_name=app.name.strip() if app else "",
        environment=inc.environment if inc else "production",
        is_simulation=bool(inc.is_simulation if inc else r.is_simulation),
    )

    r.status = "completed"
    r.root_cause_status = "CONFIRMED"
    if inc and r.root_cause.strip() and not inc.confirmed_root_cause:
        inc.confirmed_root_cause = r.root_cause.strip()
        inc.root_cause_verified_by = auth.user.name
    if not r.completed_at:
        r.completed_at = datetime.now(timezone.utc)
    r.hindsight_retained = bool(ret.get("ok"))
    r.hindsight_memory_id = ret.get("memory_id")
    record_audit(db, ws_id, auth.user, "retrospective.approve", "retrospective", r.id, f"Bank: {bank_id} | Hindsight: {ret.get('status')}")
    db.commit()

    workflow_engine.execute_trigger(
        db, ws_id, "retrospective_approved",
        {"incident_id": inc.id if inc else None, "retrospective_id": r.id, "title": r.title, "application_id": app.id if app else None},
        inc.incident_key if inc else str(r.id),
    )

    return {"ok": True, "hindsight_retain": ret}


class RetroBulkIn(BaseModel):
    retro_ids: list[int]
    action: str  # complete | assign_reviewer | set_due_date
    reviewer_id: Optional[int] = None
    due_date: Optional[str] = None


@router.post("/retrospectives/bulk")
def bulk_retro_action(
    payload: RetroBulkIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Retrospective)
        .filter(Retrospective.workspace_id == auth.workspace.id, Retrospective.id.in_(payload.retro_ids))
        .all()
    )
    now = datetime.now(timezone.utc)
    for r in rows:
        if payload.action == "complete":
            r.status = "completed"
            r.completed_at = now
        elif payload.action == "assign_reviewer" and payload.reviewer_id:
            r.reviewer_id = payload.reviewer_id
        elif payload.action == "set_due_date" and payload.due_date:
            r.due_date = datetime.fromisoformat(payload.due_date.replace("Z", "+00:00"))
    db.commit()
    return {"updated": len(rows)}


# ---------------- Follow-up Tasks ----------------


class FollowUpIn(BaseModel):
    title: str
    description: str = ""
    incident_id: Optional[int] = None
    retrospective_id: Optional[int] = None
    assigned_user_id: Optional[int] = None
    priority: str = "medium"
    status: str = "open"
    due_date: Optional[str] = None


@router.get("/follow-ups")
def list_follow_ups(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    now = datetime.now(timezone.utc)
    rows = db.query(FollowUpTask).filter(FollowUpTask.workspace_id == ws_id).order_by(FollowUpTask.created_at.desc()).all()
    users = {u.id: u.name for u in db.query(User).all()}
    incs = {i.id: i.incident_key for i in db.query(Incident).filter(Incident.workspace_id == ws_id).all()}

    out = []
    for t in rows:
        due = _utc(t.due_date)
        overdue = bool(t.status != "done" and due and due < now)
        out.append(
            {
                "id": t.id,
                "title": t.title,
                "description": t.description,
                "incident_id": t.incident_id,
                "incident_key": incs.get(t.incident_id) if t.incident_id else None,
                "assigned_user_id": t.assigned_user_id,
                "assigned_user_name": users.get(t.assigned_user_id) if t.assigned_user_id else None,
                "priority": t.priority,
                "status": t.status,
                "is_overdue": overdue,
                "due_date": t.due_date.isoformat() if t.due_date else None,
                "completed_at": t.completed_at.isoformat() if t.completed_at else None,
            }
        )
    return out


@router.post("/follow-ups")
def create_follow_up(payload: FollowUpIn, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    t = FollowUpTask(
        workspace_id=auth.workspace.id,
        title=payload.title,
        description=payload.description,
        incident_id=payload.incident_id,
        retrospective_id=payload.retrospective_id,
        assigned_user_id=payload.assigned_user_id,
        priority=payload.priority,
        status=payload.status,
        due_date=datetime.fromisoformat(payload.due_date.replace("Z", "+00:00")) if payload.due_date else None,
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return {"id": t.id}


@router.put("/follow-ups/{task_id}")
def update_follow_up(
    task_id: int,
    payload: FollowUpIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    t = db.query(FollowUpTask).filter(FollowUpTask.id == task_id, FollowUpTask.workspace_id == auth.workspace.id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Task not found")
    t.title = payload.title
    t.description = payload.description
    t.assigned_user_id = payload.assigned_user_id
    t.priority = payload.priority
    t.status = payload.status
    t.due_date = datetime.fromisoformat(payload.due_date.replace("Z", "+00:00")) if payload.due_date else None
    if payload.status == "done" and not t.completed_at:
        t.completed_at = datetime.now(timezone.utc)
    elif payload.status != "done":
        t.completed_at = None
    db.commit()
    return {"ok": True}


@router.delete("/follow-ups/{task_id}")
def delete_follow_up(task_id: int, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    db.query(FollowUpTask).filter(FollowUpTask.id == task_id, FollowUpTask.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}
