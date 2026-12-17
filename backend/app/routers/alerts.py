from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, record_audit, require_admin, require_responder
from app.database import get_db
from app.models import (
    Alert,
    AlertGroupingRule,
    AlertRoute,
    AlertSource,
    AlertUrgencyRule,
    HeartbeatMonitor,
    IntegrationConfig,
    LiveCallRoute,
    Service,
    User,
)
from app.services.incident_engine import incident_engine
from app.services.notification_service import notification_service
from app.ws_manager import ws_manager

router = APIRouter(prefix="/api/alerts", tags=["alerts"])


def _serialize_alert(a: Alert, users_map: dict[int, User], svcs_map: dict[int, Service]) -> dict:
    usr = users_map.get(a.assigned_responder_id) if a.assigned_responder_id else None
    svc = svcs_map.get(a.service_id) if a.service_id else None
    return {
        "id": a.id,
        "alert_key": a.alert_key,
        "title": a.title,
        "description": a.description,
        "source": a.source,
        "service_id": a.service_id,
        "service_name": svc.name if svc else None,
        "environment": a.environment,
        "urgency": a.urgency,
        "status": a.status,
        "fingerprint": a.fingerprint,
        "occurrence_count": a.occurrence_count,
        "group_leader_id": a.group_leader_id,
        "incident_id": a.incident_id,
        "assigned_responder_id": a.assigned_responder_id,
        "assigned_responder_name": usr.name if usr else None,
        "error_message": a.error_message,
        "stack_trace": a.stack_trace,
        "created_at": a.created_at.isoformat(),
    }


@router.get("")
def list_alerts(
    search: str = "",
    status: str = "all",
    urgency: str = "all",
    source: str = "all",
    sort_by: str = "created_at",
    sort_dir: str = "desc",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    q = db.query(Alert).filter(Alert.workspace_id == ws_id)
    if status != "all":
        q = q.filter(Alert.status == status)
    if urgency != "all":
        q = q.filter(Alert.urgency == urgency)
    if source != "all":
        q = q.filter(Alert.source == source)

    rows = q.all()
    if search.strip():
        s = search.strip().lower()
        rows = [
            a for a in rows
            if s in a.title.lower() or s in a.alert_key.lower() or s in (a.error_message or "").lower()
        ]

    reverse = sort_dir == "desc"
    if sort_by == "urgency":
        order = {"high": 3, "medium": 2, "low": 1}
        rows.sort(key=lambda a: order.get(a.urgency, 0), reverse=reverse)
    elif sort_by == "status":
        rows.sort(key=lambda a: a.status, reverse=reverse)
    else:
        rows.sort(key=lambda a: a.created_at, reverse=reverse)

    total = len(rows)
    start = (page - 1) * page_size
    sliced = rows[start : start + page_size]

    users_map = {u.id: u for u in db.query(User).all()}
    svcs_map = {s.id: s for s in db.query(Service).filter(Service.workspace_id == ws_id).all()}

    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_serialize_alert(a, users_map, svcs_map) for a in sliced],
    }


class BulkActionIn(BaseModel):
    alert_ids: list[int]
    action: str  # acknowledge | resolve | escalate | assign | group
    responder_id: Optional[int] = None
    group_leader_id: Optional[int] = None


@router.post("/bulk")
def bulk_alert_action(
    payload: BulkActionIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    alerts = db.query(Alert).filter(Alert.workspace_id == ws_id, Alert.id.in_(payload.alert_ids)).all()
    now = datetime.now(timezone.utc)
    for a in alerts:
        if payload.action == "acknowledge":
            a.status = "acknowledged"
            a.acknowledged_at = now
        elif payload.action == "resolve":
            a.status = "resolved"
            a.resolved_at = now
        elif payload.action == "escalate":
            a.status = "escalated"
            a.urgency = "high"
        elif payload.action == "assign" and payload.responder_id:
            a.assigned_responder_id = payload.responder_id
        elif payload.action == "group" and payload.group_leader_id and a.id != payload.group_leader_id:
            a.group_leader_id = payload.group_leader_id

    record_audit(db, ws_id, auth.user, f"alert.bulk_{payload.action}", "alert", str(payload.alert_ids))
    db.commit()
    ws_manager.broadcast_sync(f"ws:{ws_id}", {"type": "alerts_updated"})
    return {"updated": len(alerts)}


class AlertActionIn(BaseModel):
    responder_id: Optional[int] = None
    channel: str = "in_app"
    severity: str = "SEV2"


@router.post("/{alert_id}/acknowledge")
def acknowledge_alert(alert_id: int, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    a = db.query(Alert).filter(Alert.id == alert_id, Alert.workspace_id == auth.workspace.id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    a.status = "acknowledged"
    a.acknowledged_at = datetime.now(timezone.utc)
    if not a.assigned_responder_id:
        a.assigned_responder_id = auth.user.id
    db.commit()
    ws_manager.broadcast_sync(f"ws:{auth.workspace.id}", {"type": "alerts_updated"})
    return {"ok": True, "status": a.status}


@router.post("/{alert_id}/resolve")
def resolve_alert(alert_id: int, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    a = db.query(Alert).filter(Alert.id == alert_id, Alert.workspace_id == auth.workspace.id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    a.status = "resolved"
    a.resolved_at = datetime.now(timezone.utc)
    db.commit()
    ws_manager.broadcast_sync(f"ws:{auth.workspace.id}", {"type": "alerts_updated"})
    return {"ok": True, "status": a.status}


@router.post("/{alert_id}/assign")
def assign_alert(
    alert_id: int,
    payload: AlertActionIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    a = db.query(Alert).filter(Alert.id == alert_id, Alert.workspace_id == auth.workspace.id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    a.assigned_responder_id = payload.responder_id or auth.user.id
    db.commit()
    ws_manager.broadcast_sync(f"ws:{auth.workspace.id}", {"type": "alerts_updated"})
    return {"ok": True}


@router.post("/{alert_id}/page")
def start_paging(
    alert_id: int,
    payload: AlertActionIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    a = db.query(Alert).filter(Alert.id == alert_id, Alert.workspace_id == ws_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")

    target_user = (
        db.query(User).filter(User.id == (a.assigned_responder_id or payload.responder_id or auth.user.id)).first()
    )
    recipient = target_user.email if target_user else ""
    req_channel = payload.channel if notification_service.EXTERNAL_CHANNELS_ENABLED else "in_app"
    notif = notification_service.dispatch(
        db=db,
        workspace_id=ws_id,
        channel=req_channel,
        recipient=recipient,
        subject=f"[PAGE:{a.urgency.upper()}] {a.alert_key}: {a.title}",
        body=a.description or a.error_message,
        user_id=target_user.id if target_user else None,
    )
    if notif.delivery_status == "delivered":
        a.status = "escalated"
        db.commit()
    return {
        "delivery_status": notif.delivery_status,
        "error_detail": notif.error_detail,
        "channel": notif.channel,
        "recipient": notif.recipient,
    }


@router.post("/{alert_id}/convert-to-incident")
def convert_to_incident(
    alert_id: int,
    payload: AlertActionIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    a = db.query(Alert).filter(Alert.id == alert_id, Alert.workspace_id == ws_id).first()
    if not a:
        raise HTTPException(status_code=404, detail="Alert not found")
    if a.incident_id:
        return {"incident_id": a.incident_id, "already_linked": True}

    inc = incident_engine.create_incident(
        db=db,
        workspace_id=ws_id,
        title=a.title,
        description=a.description or a.error_message or a.title,
        severity=payload.severity,
        source=a.source,
        service_id=a.service_id,
        environment=a.environment,
        commander_id=a.assigned_responder_id or auth.user.id,
        error_message=a.error_message,
        stack_trace=a.stack_trace,
        actor_name=auth.user.name,
        auto_investigate=True,
    )
    a.incident_id = inc.id
    a.status = "escalated"
    db.commit()
    ws_manager.broadcast_sync(f"ws:{ws_id}", {"type": "alerts_updated"})
    return {"incident_id": inc.id, "incident_key": inc.incident_key}


# ---------------- Sub-tabs: Sources, Routes, Urgency, Grouping, Live Call Routing, Heartbeats ----------------


class SourceIn(BaseModel):
    name: str
    source_type: str = "sentry"
    service_id: Optional[int] = None
    webhook_secret: Optional[str] = None


@router.get("/sources")
def list_sources(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(AlertSource).filter(AlertSource.workspace_id == auth.workspace.id).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "source_type": r.source_type,
            "service_id": r.service_id,
            "enabled": r.enabled,
            "last_event_at": r.last_event_at.isoformat() if r.last_event_at else None,
        }
        for r in rows
    ]


@router.post("/sources")
def create_source(payload: SourceIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    src = AlertSource(
        workspace_id=auth.workspace.id,
        name=payload.name,
        source_type=payload.source_type,
        service_id=payload.service_id,
        webhook_secret=payload.webhook_secret or secrets.token_hex(16),
    )
    db.add(src)
    db.commit()
    db.refresh(src)
    return {"id": src.id, "name": src.name, "source_type": src.source_type}


@router.delete("/sources/{source_id}")
def delete_source(source_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(AlertSource).filter(AlertSource.id == source_id, AlertSource.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


class RouteIn(BaseModel):
    name: str
    match_service_id: Optional[int] = None
    match_urgency: Optional[str] = None
    target_team_id: Optional[int] = None
    target_user_id: Optional[int] = None
    escalation_policy_id: Optional[int] = None
    auto_create_incident: bool = False


@router.get("/routes")
def list_routes(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(AlertRoute).filter(AlertRoute.workspace_id == auth.workspace.id).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "match_service_id": r.match_service_id,
            "match_urgency": r.match_urgency,
            "target_team_id": r.target_team_id,
            "target_user_id": r.target_user_id,
            "escalation_policy_id": r.escalation_policy_id,
            "auto_create_incident": r.auto_create_incident,
            "enabled": r.enabled,
        }
        for r in rows
    ]


@router.post("/routes")
def create_route(payload: RouteIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    rt = AlertRoute(workspace_id=auth.workspace.id, **payload.model_dump())
    db.add(rt)
    db.commit()
    db.refresh(rt)
    return {"id": rt.id, "name": rt.name}


@router.delete("/routes/{route_id}")
def delete_route(route_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(AlertRoute).filter(AlertRoute.id == route_id, AlertRoute.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


class UrgencyRuleIn(BaseModel):
    name: str
    match_field: str = "level"
    match_value: str
    urgency: str = "high"


@router.get("/urgency-rules")
def list_urgency_rules(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(AlertUrgencyRule).filter(AlertUrgencyRule.workspace_id == auth.workspace.id).all()
    return [{"id": r.id, "name": r.name, "match_field": r.match_field, "match_value": r.match_value, "urgency": r.urgency, "enabled": r.enabled} for r in rows]


@router.post("/urgency-rules")
def create_urgency_rule(payload: UrgencyRuleIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    r = AlertUrgencyRule(workspace_id=auth.workspace.id, **payload.model_dump())
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "name": r.name}


class GroupingRuleIn(BaseModel):
    name: str
    group_by_service: bool = True
    group_by_signature: bool = True
    group_by_environment: bool = True
    time_window_minutes: int = 15


@router.get("/grouping-rules")
def list_grouping_rules(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(AlertGroupingRule).filter(AlertGroupingRule.workspace_id == auth.workspace.id).all()
    return [
        {
            "id": r.id,
            "name": r.name,
            "group_by_service": r.group_by_service,
            "group_by_signature": r.group_by_signature,
            "group_by_environment": r.group_by_environment,
            "time_window_minutes": r.time_window_minutes,
            "enabled": r.enabled,
        }
        for r in rows
    ]


@router.post("/grouping-rules")
def create_grouping_rule(payload: GroupingRuleIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    r = AlertGroupingRule(workspace_id=auth.workspace.id, **payload.model_dump())
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "name": r.name}


class LiveCallRouteIn(BaseModel):
    name: str
    phone_number: str = ""
    mode: str = "connect_live"
    urgency: str = "high"
    escalation_policy_id: Optional[int] = None


@router.get("/live-call-routing")
def list_live_call_routes(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    twilio_cfg = (
        db.query(IntegrationConfig)
        .filter(IntegrationConfig.workspace_id == auth.workspace.id, IntegrationConfig.provider == "twilio")
        .first()
    )
    provider_connected = bool(twilio_cfg and twilio_cfg.enabled and twilio_cfg.config_json.get("account_sid"))
    rows = db.query(LiveCallRoute).filter(LiveCallRoute.workspace_id == auth.workspace.id).all()
    return {
        "provider_connected": provider_connected,
        "provider_status": "Connected (Twilio Voice)" if provider_connected else "Not Connected — Configure Twilio Voice in Settings to activate live call routing.",
        "routes": [
            {
                "id": r.id,
                "name": r.name,
                "phone_number": r.phone_number,
                "mode": r.mode,
                "urgency": r.urgency,
                "enabled": r.enabled,
            }
            for r in rows
        ],
    }


@router.post("/live-call-routing")
def create_live_call_route(payload: LiveCallRouteIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    r = LiveCallRoute(workspace_id=auth.workspace.id, **payload.model_dump())
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "name": r.name}


class HeartbeatIn(BaseModel):
    name: str
    service_id: Optional[int] = None
    interval_seconds: int = 300
    urgency: str = "high"


@router.get("/heartbeats")
def list_heartbeats(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    rows = db.query(HeartbeatMonitor).filter(HeartbeatMonitor.workspace_id == auth.workspace.id).all()
    out = []
    for hb in rows:
        if hb.last_ping_at:
            lp = hb.last_ping_at.replace(tzinfo=timezone.utc) if hb.last_ping_at.tzinfo is None else hb.last_ping_at
            if now - lp > timedelta(seconds=hb.interval_seconds):
                hb.status = "expired"
            else:
                hb.status = "active"
        out.append(
            {
                "id": hb.id,
                "name": hb.name,
                "ping_token": hb.ping_token,
                "service_id": hb.service_id,
                "interval_seconds": hb.interval_seconds,
                "urgency": hb.urgency,
                "status": hb.status,
                "last_ping_at": hb.last_ping_at.isoformat() if hb.last_ping_at else None,
            }
        )
    db.commit()
    return out


@router.post("/heartbeats")
def create_heartbeat(payload: HeartbeatIn, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    hb = HeartbeatMonitor(
        workspace_id=auth.workspace.id,
        name=payload.name,
        ping_token=f"hb_{secrets.token_hex(10)}",
        service_id=payload.service_id,
        interval_seconds=payload.interval_seconds,
        urgency=payload.urgency,
    )
    db.add(hb)
    db.commit()
    db.refresh(hb)
    return {"id": hb.id, "name": hb.name, "ping_token": hb.ping_token}


@router.post("/heartbeats/{token}/ping")
def ping_heartbeat(token: str, db: Session = Depends(get_db)):
    hb = db.query(HeartbeatMonitor).filter(HeartbeatMonitor.ping_token == token).first()
    if not hb:
        raise HTTPException(status_code=404, detail="Heartbeat monitor not found")
    hb.last_ping_at = datetime.now(timezone.utc)
    hb.status = "active"
    db.commit()
    return {"ok": True, "status": "active", "last_ping_at": hb.last_ping_at.isoformat()}
