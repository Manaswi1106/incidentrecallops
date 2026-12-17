from __future__ import annotations

from typing import Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, record_audit, require_responder
from app.database import get_db
from app.models import (
    Alert,
    CallRecord,
    EscalationJob,
    Incident,
    OnCallSchedule,
    Service,
    User,
    WorkspaceMembership,
)
from app.services.oncall_service import oncall_service
from app.services.twilio_voice_service import twilio_voice_service

router = APIRouter(prefix="/api", tags=["twilio-voice"])


class CallResponderIn(BaseModel):
    responder_id: Optional[int] = None
    reason: str = "Manual responder voice page"


async def _verify_twilio_request(request: Request, x_twilio_signature: Optional[str]) -> dict[str, str]:
    form = await request.form()
    params = {str(k): str(v) for k, v in form.items()}
    if not twilio_voice_service.validate_signature(str(request.url), params, x_twilio_signature):
        raise HTTPException(status_code=403, detail="Invalid Twilio webhook signature")
    return params


@router.post("/twilio/voice")
async def twilio_voice_webhook(
    request: Request,
    call_record_id: int = Query(...),
    x_twilio_signature: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    await _verify_twilio_request(request, x_twilio_signature)
    twiml = twilio_voice_service.build_voice_twiml(db, call_record_id)
    return Response(content=twiml, media_type="application/xml")


@router.post("/twilio/gather")
async def twilio_gather_webhook(
    request: Request,
    call_record_id: int = Query(...),
    x_twilio_signature: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    params = await _verify_twilio_request(request, x_twilio_signature)
    digits = params.get("Digits", "")
    twiml = twilio_voice_service.handle_gather_ack(db, call_record_id, digits)
    return Response(content=twiml, media_type="application/xml")


@router.post("/twilio/status")
async def twilio_status_webhook(
    request: Request,
    call_record_id: int = Query(...),
    x_twilio_signature: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    params = await _verify_twilio_request(request, x_twilio_signature)
    call_sid = params.get("CallSid", "")
    call_status = params.get("CallStatus", "")
    dur_raw = params.get("CallDuration")
    duration = int(dur_raw) if dur_raw and dur_raw.isdigit() else None
    twilio_voice_service.handle_status_callback(db, call_record_id, call_sid, call_status, duration)
    return {"ok": True}


def _resolve_responder_for_incident(db: Session, ws_id: int, inc: Incident, explicit_id: Optional[int]) -> Optional[User]:
    target_id = explicit_id or inc.commander_id
    if not target_id and inc.service_id:
        svc = db.query(Service).filter(Service.id == inc.service_id, Service.workspace_id == ws_id).first()
        if svc and svc.schedule_id:
            sc = db.query(OnCallSchedule).filter(OnCallSchedule.id == svc.schedule_id, OnCallSchedule.workspace_id == ws_id).first()
            if sc:
                live = oncall_service.get_current_and_next(db, sc)
                if live.get("current_responder"):
                    target_id = live["current_responder"]["id"]
    if not target_id:
        return None
    mem = db.query(WorkspaceMembership).filter(WorkspaceMembership.workspace_id == ws_id, WorkspaceMembership.user_id == target_id).first()
    if not mem:
        return None
    return db.query(User).filter(User.id == target_id).first()


@router.post("/incidents/{incident_id}/call-responder")
def call_incident_responder(
    incident_id: int,
    payload: CallResponderIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == ws_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")

    responder = _resolve_responder_for_incident(db, ws_id, inc, payload.responder_id)
    if not responder:
        raise HTTPException(status_code=400, detail="No assigned commander or on-call responder found for this incident.")

    res = twilio_voice_service.initiate_call(
        db=db,
        workspace_id=ws_id,
        responder=responder,
        incident=inc,
        reason=payload.reason or f"Manual call by {auth.user.name}",
    )
    record_audit(db, ws_id, auth.user, "incident.call_responder", "incident", inc.incident_key, f"to={responder.email} ok={res.get('ok')}")
    db.commit()
    return res


@router.post("/alerts/{alert_id}/call-responder")
def call_alert_responder(
    alert_id: int,
    payload: CallResponderIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    alr = db.query(Alert).filter(Alert.id == alert_id, Alert.workspace_id == ws_id).first()
    if not alr:
        raise HTTPException(status_code=404, detail="Alert not found")

    target_id = payload.responder_id or alr.assigned_responder_id or auth.user.id
    mem = db.query(WorkspaceMembership).filter(WorkspaceMembership.workspace_id == ws_id, WorkspaceMembership.user_id == target_id).first()
    if not mem:
        raise HTTPException(status_code=404, detail="Responder is not a member of this workspace")
    responder = db.query(User).filter(User.id == target_id).first()
    if not responder:
        raise HTTPException(status_code=404, detail="Responder not found")

    inc = db.query(Incident).filter(Incident.id == alr.incident_id, Incident.workspace_id == ws_id).first() if alr.incident_id else None
    res = twilio_voice_service.initiate_call(
        db=db,
        workspace_id=ws_id,
        responder=responder,
        incident=inc,
        alert=alr,
        reason=payload.reason or f"Alert call by {auth.user.name}",
    )
    record_audit(db, ws_id, auth.user, "alert.call_responder", "alert", alr.alert_key, f"to={responder.email} ok={res.get('ok')}")
    db.commit()
    return res


@router.get("/oncall/calls")
def list_workspace_calls(
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    calls = (
        db.query(CallRecord)
        .filter(CallRecord.workspace_id == ws_id)
        .order_by(CallRecord.initiated_at.desc())
        .limit(50)
        .all()
    )
    jobs = (
        db.query(EscalationJob)
        .filter(EscalationJob.workspace_id == ws_id)
        .order_by(EscalationJob.created_at.desc())
        .limit(30)
        .all()
    )
    users = {u.id: u.name for u in db.query(User).all()}
    incs = {i.id: i.incident_key for i in db.query(Incident).filter(Incident.workspace_id == ws_id).all()}
    return {
        "calls": [
            {
                "id": c.id,
                "incident_id": c.incident_id,
                "incident_key": incs.get(c.incident_id) if c.incident_id else None,
                "alert_id": c.alert_id,
                "responder_id": c.responder_id,
                "responder_name": users.get(c.responder_id, "Responder") if c.responder_id else "Responder",
                "twilio_call_sid": c.twilio_call_sid,
                "to_number_masked": c.to_number_masked,
                "call_status": c.call_status,
                "call_duration_seconds": c.call_duration_seconds,
                "acknowledged": c.acknowledged,
                "acknowledged_at": c.acknowledged_at.isoformat() if c.acknowledged_at else None,
                "escalation_reason": c.escalation_reason,
                "error_detail": c.error_detail,
                "initiated_at": c.initiated_at.isoformat(),
                "completed_at": c.completed_at.isoformat() if c.completed_at else None,
            }
            for c in calls
        ],
        "escalation_jobs": [
            {
                "id": j.id,
                "incident_id": j.incident_id,
                "incident_key": incs.get(j.incident_id),
                "policy_id": j.policy_id,
                "current_step_order": j.current_step_order,
                "status": j.status,
                "next_run_at": j.next_run_at.isoformat() if j.next_run_at else None,
                "last_error": j.last_error or "",
            }
            for j in jobs
        ],
    }
