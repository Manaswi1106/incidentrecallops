from __future__ import annotations

import calendar
from datetime import datetime, timezone
from typing import Any, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth
from app.database import get_db
from app.models import Alert, Incident, Notification, Retrospective, Runbook, Service

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


def _utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _pct_change(current: float, previous: float) -> Optional[float]:
    if previous <= 0:
        return None  # Insufficient historical data
    return round(((current - previous) / previous) * 100.0, 1)


@router.get("/home")
def get_home_dashboard(
    scope: str = Query("all", pattern="^(all|mine)$"),
    year: Optional[int] = None,
    month: Optional[int] = None,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    now = datetime.now(timezone.utc)
    target_year = year or now.year
    target_month = month or now.month

    services_map = {
        s.id: s for s in db.query(Service).filter(Service.workspace_id == ws_id).all()
    }

    q = db.query(Incident).filter(Incident.workspace_id == ws_id)
    if scope == "mine":
        q = q.filter(Incident.commander_id == auth.user.id)
    all_incidents = q.order_by(Incident.created_at.desc()).all()

    active_cards = []
    for inc in all_incidents:
        if inc.status in ("active", "investigating", "mitigated"):
            created = _utc(inc.created_at) or now
            dur_mins = max(int((now - created).total_seconds() // 60), 0)
            svc = services_map.get(inc.service_id) if inc.service_id else None
            active_cards.append(
                {
                    "id": inc.id,
                    "incident_key": inc.incident_key,
                    "title": inc.title,
                    "severity": inc.severity,
                    "status": inc.status,
                    "description": inc.description,
                    "service_name": svc.name if svc else "Unassigned",
                    "duration_minutes": dur_mins,
                    "created_at": created.isoformat(),
                }
            )

    # Selected month boundaries
    days_in_month = calendar.monthrange(target_year, target_month)[1]
    month_start = datetime(target_year, target_month, 1, tzinfo=timezone.utc)
    month_end = datetime(target_year, target_month, days_in_month, 23, 59, 59, tzinfo=timezone.utc)

    # Previous equivalent month boundaries
    prev_month = 12 if target_month == 1 else target_month - 1
    prev_year = target_year - 1 if target_month == 1 else target_year
    prev_days = calendar.monthrange(prev_year, prev_month)[1]
    prev_start = datetime(prev_year, prev_month, 1, tzinfo=timezone.utc)
    prev_end = datetime(prev_year, prev_month, prev_days, 23, 59, 59, tzinfo=timezone.utc)

    cur_created = [i for i in all_incidents if month_start <= (_utc(i.created_at) or now) <= month_end]
    prev_created = [i for i in all_incidents if prev_start <= (_utc(i.created_at) or now) <= prev_end]

    cur_resolved = [
        i for i in all_incidents
        if i.resolved_at and month_start <= _utc(i.resolved_at) <= month_end
    ]
    prev_resolved = [
        i for i in all_incidents
        if i.resolved_at and prev_start <= _utc(i.resolved_at) <= prev_end
    ]

    cur_res_mins = [
        (_utc(i.resolved_at) - (_utc(i.detected_at) or _utc(i.created_at))).total_seconds() / 60.0
        for i in cur_resolved
        if _utc(i.resolved_at) and (_utc(i.detected_at) or _utc(i.created_at))
    ]
    prev_res_mins = [
        (_utc(i.resolved_at) - (_utc(i.detected_at) or _utc(i.created_at))).total_seconds() / 60.0
        for i in prev_resolved
        if _utc(i.resolved_at) and (_utc(i.detected_at) or _utc(i.created_at))
    ]

    avg_res = round(sum(cur_res_mins) / len(cur_res_mins), 1) if cur_res_mins else None
    prev_avg_res = round(sum(prev_res_mins) / len(prev_res_mins), 1) if prev_res_mins else None

    # Activity heatmap for selected month (1..days_in_month)
    day_counts = {d: 0 for d in range(1, days_in_month + 1)}
    for inc in cur_created:
        c = _utc(inc.created_at)
        if c:
            day_counts[c.day] = day_counts.get(c.day, 0) + 1
    heatmap = [
        {
            "date": f"{target_year:04d}-{target_month:02d}-{d:02d}",
            "day": d,
            "count": day_counts[d],
        }
        for d in range(1, days_in_month + 1)
    ]

    # Monthly trend across last 6 months from real DB records
    monthly_trends: list[dict[str, Any]] = []
    y, m = target_year, target_month
    pts = []
    for _ in range(6):
        pts.append((y, m))
        m -= 1
        if m == 0:
            m = 12
            y -= 1
    for yy, mm in reversed(pts):
        dmax = calendar.monthrange(yy, mm)[1]
        ms = datetime(yy, mm, 1, tzinfo=timezone.utc)
        me = datetime(yy, mm, dmax, 23, 59, 59, tzinfo=timezone.utc)
        c_cnt = sum(1 for i in all_incidents if ms <= (_utc(i.created_at) or now) <= me)
        r_cnt = sum(1 for i in all_incidents if i.resolved_at and ms <= _utc(i.resolved_at) <= me)
        monthly_trends.append({"month": f"{yy:04d}-{mm:02d}", "created": c_cnt, "resolved": r_cnt})

    return {
        "active_incidents": active_cards,
        "insights": {
            "year": target_year,
            "month": target_month,
            "scope": scope,
            "incidents_created": len(cur_created),
            "incidents_created_pct_change": _pct_change(len(cur_created), len(prev_created)),
            "incidents_resolved": len(cur_resolved),
            "incidents_resolved_pct_change": _pct_change(len(cur_resolved), len(prev_resolved)),
            "avg_resolution_minutes": avg_res,
            "avg_resolution_pct_change": (
                _pct_change(avg_res, prev_avg_res)
                if (avg_res is not None and prev_avg_res is not None)
                else None
            ),
            "heatmap": heatmap,
            "monthly_trends": monthly_trends,
        },
    }


@router.get("/search")
def global_search(
    q: str = Query("", min_length=0),
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    term = q.strip().lower()
    ws_id = auth.workspace.id
    if not term:
        return {"incidents": [], "alerts": [], "services": [], "runbooks": [], "retrospectives": []}

    incs = [
        {"id": i.id, "key": i.incident_key, "title": i.title, "severity": i.severity, "status": i.status}
        for i in db.query(Incident).filter(Incident.workspace_id == ws_id).all()
        if term in i.title.lower() or term in i.incident_key.lower() or term in (i.description or "").lower()
    ][:6]

    alrs = [
        {"id": a.id, "key": a.alert_key, "title": a.title, "urgency": a.urgency, "status": a.status}
        for a in db.query(Alert).filter(Alert.workspace_id == ws_id).all()
        if term in a.title.lower() or term in a.alert_key.lower()
    ][:6]

    svcs = [
        {"id": s.id, "name": s.name, "slug": s.slug, "status": s.current_status}
        for s in db.query(Service).filter(Service.workspace_id == ws_id).all()
        if term in s.name.lower() or term in s.slug.lower()
    ][:6]

    rbs = [
        {"id": r.id, "code": r.code, "title": r.title}
        for r in db.query(Runbook).filter(Runbook.workspace_id == ws_id).all()
        if term in r.code.lower() or term in r.title.lower()
    ][:6]

    retros = [
        {"id": rt.id, "incident_id": rt.incident_id, "title": rt.title, "status": rt.status}
        for rt in db.query(Retrospective).filter(Retrospective.workspace_id == ws_id).all()
        if term in rt.title.lower()
    ][:6]

    return {
        "incidents": incs,
        "alerts": alrs,
        "services": svcs,
        "runbooks": rbs,
        "retrospectives": retros,
    }


@router.get("/notifications")
def list_notifications(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = (
        db.query(Notification)
        .filter(Notification.workspace_id == auth.workspace.id)
        .order_by(Notification.created_at.desc())
        .limit(50)
        .all()
    )
    return [
        {
            "id": n.id,
            "channel": n.channel,
            "recipient": n.recipient,
            "subject": n.subject,
            "body": n.body,
            "delivery_status": n.delivery_status,
            "error_detail": n.error_detail,
            "read": n.read,
            "created_at": n.created_at.isoformat(),
        }
        for n in rows
    ]


@router.post("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: int, auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)
):
    n = (
        db.query(Notification)
        .filter(Notification.id == notif_id, Notification.workspace_id == auth.workspace.id)
        .first()
    )
    if n:
        n.read = True
        db.commit()
    return {"ok": True}
