from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, require_admin, require_responder
from app.database import get_db
from app.models import (
    EscalationPolicy,
    Incident,
    OnCallHoliday,
    OnCallSchedule,
    OnCallShift,
    PayRule,
    Team,
)
from app.services.oncall_service import oncall_service

router = APIRouter(prefix="/api/oncall", tags=["oncall"])


class ScheduleIn(BaseModel):
    name: str
    team_id: Optional[int] = None
    timezone: str = "UTC"
    rotation_type: str = "weekly"
    rotation_interval_hours: int = 168
    handoff_hour: int = 9
    responder_ids: list[int] = []


@router.get("/schedules")
def list_schedules(
    search: str = "",
    team_id: Optional[int] = None,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    q = db.query(OnCallSchedule).filter(OnCallSchedule.workspace_id == ws_id)
    if team_id:
        q = q.filter(OnCallSchedule.team_id == team_id)
    rows = q.all()
    if search.strip():
        s = search.strip().lower()
        rows = [r for r in rows if s in r.name.lower()]

    teams = {t.id: t.name for t in db.query(Team).filter(Team.workspace_id == ws_id).all()}
    policies = db.query(EscalationPolicy).filter(EscalationPolicy.workspace_id == ws_id).all()

    out = []
    for sc in rows:
        live = oncall_service.get_current_and_next(db, sc)
        linked_policies = [
            {"id": p.id, "name": p.name}
            for p in policies
            if any(st.get("target_type") == "schedule" and st.get("target_id") == sc.id for st in (p.steps_json or []))
        ]
        out.append(
            {
                "id": sc.id,
                "name": sc.name,
                "team_id": sc.team_id,
                "team_name": teams.get(sc.team_id) if sc.team_id else None,
                "timezone": sc.timezone,
                "rotation_type": sc.rotation_type,
                "rotation_interval_hours": sc.rotation_interval_hours,
                "handoff_hour": sc.handoff_hour,
                "responder_ids": sc.responder_ids_json or [],
                "current_responder": live["current_responder"],
                "next_responder": live["next_responder"],
                "status": live["status"],
                "escalation_policies": linked_policies,
            }
        )
    return out


@router.post("/schedules")
def create_schedule(payload: ScheduleIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    sc = OnCallSchedule(
        workspace_id=auth.workspace.id,
        team_id=payload.team_id,
        name=payload.name,
        timezone=payload.timezone,
        rotation_type=payload.rotation_type,
        rotation_interval_hours=payload.rotation_interval_hours,
        handoff_hour=payload.handoff_hour,
        responder_ids_json=payload.responder_ids,
    )
    db.add(sc)
    db.commit()
    db.refresh(sc)
    return {"id": sc.id, "name": sc.name}


@router.put("/schedules/{schedule_id}")
def update_schedule(
    schedule_id: int,
    payload: ScheduleIn,
    auth: AuthContext = Depends(require_admin),
    db: Session = Depends(get_db),
):
    sc = db.query(OnCallSchedule).filter(OnCallSchedule.id == schedule_id, OnCallSchedule.workspace_id == auth.workspace.id).first()
    if not sc:
        raise HTTPException(status_code=404, detail="Schedule not found")
    sc.name = payload.name
    sc.team_id = payload.team_id
    sc.timezone = payload.timezone
    sc.rotation_type = payload.rotation_type
    sc.rotation_interval_hours = payload.rotation_interval_hours
    sc.handoff_hour = payload.handoff_hour
    sc.responder_ids_json = payload.responder_ids
    db.commit()
    return {"ok": True}


@router.delete("/schedules/{schedule_id}")
def delete_schedule(schedule_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(OnCallSchedule).filter(OnCallSchedule.id == schedule_id, OnCallSchedule.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


@router.get("/calendar")
def get_calendar_blocks(
    start: str = Query(...),
    end: str = Query(...),
    schedule_id: Optional[int] = None,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    s_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
    e_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    blocks = oncall_service.generate_calendar_blocks(db, auth.workspace.id, s_dt, e_dt, schedule_id)
    holidays = db.query(OnCallHoliday).filter(OnCallHoliday.workspace_id == auth.workspace.id).all()
    return {
        "blocks": blocks,
        "holidays": [{"id": h.id, "name": h.name, "date_str": h.date_str, "timezone": h.timezone} for h in holidays],
    }


@router.get("/calendar/export.ics", response_class=PlainTextResponse)
def export_ics(
    start: str = Query(...),
    end: str = Query(...),
    schedule_id: Optional[int] = None,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    s_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
    e_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    blocks = oncall_service.generate_calendar_blocks(db, auth.workspace.id, s_dt, e_dt, schedule_id)
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//RecallOps AI//On-Call//EN"]
    for b in blocks:
        dt_s = datetime.fromisoformat(b["starts_at"]).strftime("%Y%m%dT%H%M%SZ")
        dt_e = datetime.fromisoformat(b["ends_at"]).strftime("%Y%m%dT%H%M%SZ")
        lines.extend([
            "BEGIN:VEVENT",
            f"UID:{b['id']}@recallops.ai",
            f"DTSTART:{dt_s}",
            f"DTEND:{dt_e}",
            f"SUMMARY:{b['schedule_name']} - {b['user_name']}",
            "END:VEVENT",
        ])
    lines.append("END:VCALENDAR")
    return "\r\n".join(lines)


class ShiftIn(BaseModel):
    schedule_id: int
    user_id: int
    starts_at: str
    ends_at: str
    is_override: bool = True
    notes: str = ""


@router.get("/shifts")
def list_shifts(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(OnCallShift).filter(OnCallShift.workspace_id == auth.workspace.id).order_by(OnCallShift.starts_at.desc()).all()
    return [
        {
            "id": s.id,
            "schedule_id": s.schedule_id,
            "user_id": s.user_id,
            "starts_at": s.starts_at.isoformat(),
            "ends_at": s.ends_at.isoformat(),
            "is_override": s.is_override,
            "notes": s.notes,
        }
        for s in rows
    ]


@router.post("/shifts")
def create_shift(payload: ShiftIn, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    sh = OnCallShift(
        workspace_id=auth.workspace.id,
        schedule_id=payload.schedule_id,
        user_id=payload.user_id,
        starts_at=datetime.fromisoformat(payload.starts_at.replace("Z", "+00:00")),
        ends_at=datetime.fromisoformat(payload.ends_at.replace("Z", "+00:00")),
        is_override=payload.is_override,
        notes=payload.notes,
    )
    db.add(sh)
    db.commit()
    db.refresh(sh)
    return {"id": sh.id}


class HolidayIn(BaseModel):
    name: str
    date_str: str
    timezone: str = "UTC"


@router.get("/holidays")
def list_holidays(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(OnCallHoliday).filter(OnCallHoliday.workspace_id == auth.workspace.id).all()
    return [{"id": h.id, "name": h.name, "date_str": h.date_str, "timezone": h.timezone} for h in rows]


@router.post("/holidays")
def create_holiday(payload: HolidayIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    h = OnCallHoliday(workspace_id=auth.workspace.id, **payload.model_dump())
    db.add(h)
    db.commit()
    db.refresh(h)
    return {"id": h.id}


class EscalationPolicyIn(BaseModel):
    name: str
    team_id: Optional[int] = None
    description: str = ""
    steps: list[dict] = []


@router.get("/escalation-policies")
def list_escalation_policies(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(EscalationPolicy).filter(EscalationPolicy.workspace_id == auth.workspace.id).all()
    return [
        {"id": p.id, "name": p.name, "team_id": p.team_id, "description": p.description, "steps": p.steps_json or []}
        for p in rows
    ]


@router.post("/escalation-policies")
def create_escalation_policy(payload: EscalationPolicyIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    p = EscalationPolicy(
        workspace_id=auth.workspace.id,
        team_id=payload.team_id,
        name=payload.name,
        description=payload.description,
        steps_json=payload.steps,
    )
    db.add(p)
    db.commit()
    db.refresh(p)
    return {"id": p.id, "name": p.name}


@router.post("/escalation-policies/{policy_id}/trigger/{incident_id}")
def trigger_policy_for_incident(
    policy_id: int,
    incident_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    pol = db.query(EscalationPolicy).filter(EscalationPolicy.id == policy_id, EscalationPolicy.workspace_id == auth.workspace.id).first()
    inc = db.query(Incident).filter(Incident.id == incident_id, Incident.workspace_id == auth.workspace.id).first()
    if not pol or not inc:
        raise HTTPException(status_code=404, detail="Policy or Incident not found")
    res = oncall_service.trigger_escalation(db, auth.workspace.id, inc, pol)
    return {"results": res}


@router.get("/readiness")
def get_readiness(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    return oncall_service.compute_readiness_report(db, auth.workspace.id)


class PayRuleIn(BaseModel):
    name: str
    currency: str = "USD"
    weekday_hourly_rate: float = 0.0
    weekend_hourly_rate: float = 0.0
    holiday_multiplier: float = 1.5
    incident_response_bonus: float = 0.0


@router.get("/pay-rules")
def list_pay_rules(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(PayRule).filter(PayRule.workspace_id == auth.workspace.id).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "currency": r.currency,
            "weekday_hourly_rate": r.weekday_hourly_rate,
            "weekend_hourly_rate": r.weekend_hourly_rate,
            "holiday_multiplier": r.holiday_multiplier,
            "incident_response_bonus": r.incident_response_bonus,
        }
        for r in rows
    ]


@router.post("/pay-rules")
def create_pay_rule(payload: PayRuleIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    r = PayRule(workspace_id=auth.workspace.id, **payload.model_dump())
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "name": r.name}


@router.get("/pay-calculator")
def calculate_pay(
    start: str = Query(...),
    end: str = Query(...),
    pay_rule_id: Optional[int] = None,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    s_dt = datetime.fromisoformat(start.replace("Z", "+00:00"))
    e_dt = datetime.fromisoformat(end.replace("Z", "+00:00"))
    return oncall_service.compute_pay_report(db, auth.workspace.id, s_dt, e_dt, pay_rule_id)
