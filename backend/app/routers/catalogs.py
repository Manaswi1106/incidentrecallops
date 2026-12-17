from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import AuthContext, get_current_auth, hash_password, record_audit, require_admin, require_responder
from app.database import get_db
from app.models import (
    Application,
    Environment,
    HealthCheckResult,
    Incident,
    MaintenanceAnnouncement,
    Runbook,
    Service,
    Team,
    User,
    WorkspaceMembership,
)
from app.services.hindsight_service import hindsight_service
from app.ws_manager import ws_manager

router = APIRouter(prefix="/api/catalogs", tags=["catalogs"])


def _slug(val: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", val.lower()).strip("-") or "item"


# ---------------- Applications ----------------


class ApplicationIn(BaseModel):
    name: str
    description: str = ""
    environment: str = "production"
    repo_url: str = ""


def _serialize_app(a: Application) -> dict:
    return {
        "id": a.id,
        "name": a.name.strip(),
        "slug": a.slug,
        "description": a.description,
        "environment": a.environment,
        "repo_url": a.repo_url,
        "hindsight_bank_id": a.hindsight_bank_id,
        "hindsight_provision_status": a.hindsight_provision_status or "not_provisioned",
        "hindsight_provision_error": a.hindsight_provision_error or "",
        "hindsight_provisioned_at": a.hindsight_provisioned_at.isoformat() if a.hindsight_provisioned_at else None,
    }


@router.get("/applications")
def list_applications(
    verify: bool = False,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    rows = db.query(Application).filter(Application.workspace_id == ws_id).all()
    if verify:
        changed = False
        for a in rows:
            exists, err = hindsight_service.bank_exists(db, ws_id, a.hindsight_bank_id)
            if err:
                a.hindsight_provision_status = "failed"
                a.hindsight_provision_error = err
                changed = True
            elif exists:
                if a.hindsight_provision_status != "provisioned":
                    a.hindsight_provision_status = "provisioned"
                    a.hindsight_provision_error = ""
                    if not a.hindsight_provisioned_at:
                        a.hindsight_provisioned_at = datetime.now(timezone.utc)
                    changed = True
            else:
                if a.hindsight_provision_status != "not_provisioned":
                    a.hindsight_provision_status = "not_provisioned"
                    changed = True
        if changed:
            db.commit()
    return [_serialize_app(a) for a in rows]


@router.post("/applications")
def create_application(payload: ApplicationIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Application name cannot be empty.")
    slug = _slug(clean_name)
    existing = (
        db.query(Application)
        .filter(Application.workspace_id == ws_id, Application.slug == slug)
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Application with slug '{slug}' already exists in this workspace (bank: {existing.hindsight_bank_id}).",
        )

    bank_id = f"ws-{ws_id}-app-{slug}"
    prov = hindsight_service.ensure_bank(
        db=db,
        workspace_id=ws_id,
        bank_id=bank_id,
        app_name=clean_name,
        environment=payload.environment,
    )

    app = Application(
        workspace_id=ws_id,
        name=clean_name,
        slug=slug,
        description=payload.description.strip(),
        environment=payload.environment.strip() or "production",
        repo_url=payload.repo_url.strip(),
        hindsight_bank_id=bank_id,
        hindsight_provision_status="provisioned" if prov["ok"] else "failed",
        hindsight_provision_error=prov.get("error", ""),
        hindsight_provisioned_at=datetime.now(timezone.utc) if prov["ok"] else None,
    )
    db.add(app)
    record_audit(db, ws_id, auth.user, "application.create", "application", slug, f"bank={bank_id} status={app.hindsight_provision_status}")
    db.commit()
    db.refresh(app)
    return _serialize_app(app)


@router.post("/applications/{app_id}/provision-bank")
def provision_application_bank(
    app_id: int,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    app = db.query(Application).filter(Application.id == app_id, Application.workspace_id == ws_id).first()
    if not app:
        raise HTTPException(status_code=404, detail="Application not found")

    prov = hindsight_service.ensure_bank(
        db=db,
        workspace_id=ws_id,
        bank_id=app.hindsight_bank_id,
        app_name=app.name.strip(),
        environment=app.environment,
    )
    app.hindsight_provision_status = "provisioned" if prov["ok"] else "failed"
    app.hindsight_provision_error = prov.get("error", "")
    if prov["ok"]:
        app.hindsight_provisioned_at = datetime.now(timezone.utc)
    record_audit(db, ws_id, auth.user, "application.provision_bank", "application", app.slug, app.hindsight_provision_status)
    db.commit()
    db.refresh(app)
    return _serialize_app(app)


@router.delete("/applications/{app_id}")
def delete_application(app_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(Application).filter(Application.id == app_id, Application.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


# ---------------- Teams ----------------


class TeamIn(BaseModel):
    name: str
    slack_channel: str = ""
    description: str = ""


@router.get("/teams")
def list_teams(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(Team).filter(Team.workspace_id == auth.workspace.id).all()
    return [{"id": t.id, "name": t.name, "slug": t.slug, "slack_channel": t.slack_channel, "description": t.description} for t in rows]


@router.post("/teams")
def create_team(payload: TeamIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    t = Team(workspace_id=auth.workspace.id, name=payload.name, slug=_slug(payload.name), slack_channel=payload.slack_channel, description=payload.description)
    db.add(t)
    db.commit()
    db.refresh(t)
    return {"id": t.id, "name": t.name}


@router.delete("/teams/{team_id}")
def delete_team(team_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(Team).filter(Team.id == team_id, Team.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


# ---------------- Users & Roles ----------------


@router.get("/users")
def list_workspace_users(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = (
        db.query(User, WorkspaceMembership)
        .join(WorkspaceMembership, WorkspaceMembership.user_id == User.id)
        .filter(WorkspaceMembership.workspace_id == auth.workspace.id)
        .all()
    )
    return [
        {
            "id": u.id,
            "name": u.name,
            "email": u.email,
            "role": m.role,
            "timezone": u.timezone,
            "mobile_number": u.mobile_number or "",
            "phone_notifications_enabled": bool(u.phone_notifications_enabled),
            "phone_consent": bool(u.phone_consent),
            "availability_status": u.availability_status or "available",
        }
        for u, m in rows
    ]


class InviteUserIn(BaseModel):
    name: str
    email: str
    password: str
    role: str = "responder"
    mobile_number: str = ""
    phone_notifications_enabled: bool = False
    phone_consent: bool = False
    availability_status: str = "available"


class ResponderProfileUpdateIn(BaseModel):
    mobile_number: Optional[str] = None
    phone_notifications_enabled: Optional[bool] = None
    phone_consent: Optional[bool] = None
    availability_status: Optional[str] = None


def _validate_phone_e164(phone: str) -> str:
    cleaned = re.sub(r"[\s\-()]", "", phone.strip())
    if not cleaned:
        return ""
    digits_only = re.sub(r"\D", "", cleaned)
    if digits_only in {"911", "112", "999", "100", "101", "102", "108", "000", "110", "119"} or digits_only.endswith("911") and len(digits_only) <= 4:
        raise HTTPException(status_code=400, detail="Emergency telephone numbers are strictly prohibited.")
    if not re.match(r"^\+[1-9]\d{6,14}$", cleaned):
        raise HTTPException(status_code=400, detail="Mobile number must be in valid international E.164 format (e.g., +14155551234).")
    return cleaned


@router.post("/users")
def add_workspace_user(payload: InviteUserIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    phone = _validate_phone_e164(payload.mobile_number)
    if payload.phone_notifications_enabled and not payload.phone_consent:
        raise HTTPException(status_code=400, detail="Explicit responder consent is required before enabling phone notifications.")
    user = db.query(User).filter(User.email == email).first()
    if not user:
        user = User(
            email=email,
            name=payload.name.strip(),
            password_hash=hash_password(payload.password),
            mobile_number=phone,
            phone_notifications_enabled=bool(payload.phone_notifications_enabled and payload.phone_consent),
            phone_consent=bool(payload.phone_consent),
            availability_status=payload.availability_status,
        )
        db.add(user)
        db.flush()
    existing_mem = (
        db.query(WorkspaceMembership)
        .filter(WorkspaceMembership.user_id == user.id, WorkspaceMembership.workspace_id == auth.workspace.id)
        .first()
    )
    if existing_mem:
        existing_mem.role = payload.role
    else:
        db.add(WorkspaceMembership(user_id=user.id, workspace_id=auth.workspace.id, role=payload.role))
    record_audit(db, auth.workspace.id, auth.user, "team.add_member", "user", user.email, payload.role)
    db.commit()
    return {"id": user.id, "email": user.email, "role": payload.role}


@router.put("/users/{user_id}/responder")
def update_responder_settings(
    user_id: int,
    payload: ResponderProfileUpdateIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    ws_id = auth.workspace.id
    mem = (
        db.query(WorkspaceMembership)
        .filter(WorkspaceMembership.user_id == user_id, WorkspaceMembership.workspace_id == ws_id)
        .first()
    )
    if not mem:
        raise HTTPException(status_code=404, detail="Member not found in workspace")
    if auth.role != "admin" and auth.user.id != user_id:
        raise HTTPException(status_code=403, detail="Only admins or the responder themselves may update phone settings.")
    u = db.query(User).filter(User.id == user_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="User not found")
    if payload.mobile_number is not None:
        u.mobile_number = _validate_phone_e164(payload.mobile_number)
    if payload.phone_consent is not None:
        u.phone_consent = payload.phone_consent
        if not payload.phone_consent:
            u.phone_notifications_enabled = False
    if payload.phone_notifications_enabled is not None:
        if payload.phone_notifications_enabled and not u.phone_consent:
            raise HTTPException(status_code=400, detail="Responder consent is required before enabling phone calls.")
        u.phone_notifications_enabled = payload.phone_notifications_enabled
    if payload.availability_status is not None:
        if payload.availability_status not in {"available", "busy", "offline"}:
            raise HTTPException(status_code=400, detail="Availability status must be available, busy, or offline.")
        u.availability_status = payload.availability_status
    record_audit(db, ws_id, auth.user, "responder.update", "user", u.email, f"avail={u.availability_status} calls={u.phone_notifications_enabled}")
    db.commit()
    return {"ok": True}


class RoleUpdateIn(BaseModel):
    role: str


@router.put("/users/{user_id}/role")
def update_user_role(user_id: int, payload: RoleUpdateIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    mem = (
        db.query(WorkspaceMembership)
        .filter(WorkspaceMembership.user_id == user_id, WorkspaceMembership.workspace_id == auth.workspace.id)
        .first()
    )
    if not mem:
        raise HTTPException(status_code=404, detail="Member not found")
    mem.role = payload.role
    db.commit()
    return {"ok": True}


# ---------------- Environments ----------------


class EnvironmentIn(BaseModel):
    name: str
    is_production: bool = True


@router.get("/environments")
def list_environments(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    rows = db.query(Environment).filter(Environment.workspace_id == auth.workspace.id).all()
    return [{"id": e.id, "name": e.name, "slug": e.slug, "is_production": e.is_production} for e in rows]


@router.post("/environments")
def create_environment(payload: EnvironmentIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    e = Environment(workspace_id=auth.workspace.id, name=payload.name, slug=_slug(payload.name), is_production=payload.is_production)
    db.add(e)
    db.commit()
    db.refresh(e)
    return {"id": e.id, "name": e.name}


# ---------------- Services & Status Pages ----------------


class ServiceIn(BaseModel):
    name: str
    description: str = ""
    application_id: Optional[int] = None
    team_id: Optional[int] = None
    schedule_id: Optional[int] = None
    environment: str = "production"
    health_endpoint: str = ""
    monitoring_integration: str = ""
    dependencies: list[str] = []


@router.get("/services")
def list_services(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    rows = db.query(Service).filter(Service.workspace_id == ws_id).all()
    teams = {t.id: t.name for t in db.query(Team).filter(Team.workspace_id == ws_id).all()}
    apps = {a.id: a.name for a in db.query(Application).filter(Application.workspace_id == ws_id).all()}

    out = []
    for s in rows:
        checks = (
            db.query(HealthCheckResult)
            .filter(HealthCheckResult.service_id == s.id)
            .order_by(HealthCheckResult.checked_at.desc())
            .limit(30)
            .all()
        )
        uptime_pct = None
        if checks:
            up_cnt = sum(1 for c in checks if c.status == "operational")
            uptime_pct = round((up_cnt / len(checks)) * 100.0, 2)
        out.append(
            {
                "id": s.id,
                "name": s.name,
                "slug": s.slug,
                "description": s.description,
                "application_id": s.application_id,
                "application_name": apps.get(s.application_id) if s.application_id else None,
                "team_id": s.team_id,
                "team_name": teams.get(s.team_id) if s.team_id else None,
                "schedule_id": s.schedule_id,
                "environment": s.environment,
                "health_endpoint": s.health_endpoint,
                "monitoring_integration": s.monitoring_integration,
                "dependencies": s.dependencies_json or [],
                "current_status": s.current_status,
                "last_checked_at": s.last_checked_at.isoformat() if s.last_checked_at else None,
                "uptime_percentage": uptime_pct,
                "check_count": len(checks),
            }
        )
    return out


@router.post("/services")
def create_service(payload: ServiceIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    if payload.application_id is not None:
        app_ok = db.query(Application).filter(Application.id == payload.application_id, Application.workspace_id == ws_id).first()
        if not app_ok:
            raise HTTPException(status_code=404, detail="Application not found in workspace")
    s = Service(
        workspace_id=ws_id,
        application_id=payload.application_id,
        team_id=payload.team_id,
        schedule_id=payload.schedule_id,
        name=payload.name.strip(),
        slug=_slug(payload.name),
        description=payload.description,
        environment=payload.environment,
        health_endpoint=payload.health_endpoint,
        monitoring_integration=payload.monitoring_integration,
        dependencies_json=payload.dependencies,
    )
    db.add(s)
    db.commit()
    db.refresh(s)
    return {"id": s.id, "slug": s.slug}


@router.put("/services/{service_id}")
def update_service(service_id: int, payload: ServiceIn, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    s = db.query(Service).filter(Service.id == service_id, Service.workspace_id == ws_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Service not found")
    if payload.application_id is not None:
        app_ok = db.query(Application).filter(Application.id == payload.application_id, Application.workspace_id == ws_id).first()
        if not app_ok:
            raise HTTPException(status_code=404, detail="Application not found in workspace")
    s.name = payload.name.strip()
    s.description = payload.description
    s.application_id = payload.application_id
    s.team_id = payload.team_id
    s.schedule_id = payload.schedule_id
    s.environment = payload.environment
    s.health_endpoint = payload.health_endpoint
    s.monitoring_integration = payload.monitoring_integration
    s.dependencies_json = payload.dependencies
    db.commit()
    return {"ok": True}


@router.delete("/services/{service_id}")
def delete_service(service_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(Service).filter(Service.id == service_id, Service.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}


class ManualStatusIn(BaseModel):
    status: str  # operational | degraded | partial_outage | major_outage | maintenance | unknown
    detail: str = ""


@router.post("/services/{service_id}/check-health")
def check_service_health(service_id: int, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    s = db.query(Service).filter(Service.id == service_id, Service.workspace_id == ws_id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Service not found")
    now = datetime.now(timezone.utc)
    if not s.health_endpoint:
        s.current_status = "unknown"
        s.last_checked_at = now
        db.add(HealthCheckResult(workspace_id=ws_id, service_id=s.id, status="unknown", detail="No health endpoint configured"))
        db.commit()
        return {"status": "unknown", "detail": "No health endpoint configured"}

    try:
        with httpx.Client(timeout=5.0) as hc:
            t0 = datetime.now(timezone.utc)
            resp = hc.get(s.health_endpoint)
            ms = round((datetime.now(timezone.utc) - t0).total_seconds() * 1000.0, 2)
            status = "operational" if 200 <= resp.status_code < 400 else "degraded"
            s.current_status = status
            s.last_checked_at = now
            db.add(
                HealthCheckResult(
                    workspace_id=ws_id,
                    service_id=s.id,
                    status=status,
                    http_status=resp.status_code,
                    latency_ms=ms,
                    detail=f"HTTP {resp.status_code} in {ms}ms",
                )
            )
            db.commit()
            ws_manager.broadcast_sync(f"ws:{ws_id}", {"type": "service_health_changed", "service_id": s.id, "status": status})
            return {"status": status, "http_status": resp.status_code, "latency_ms": ms}
    except Exception as exc:
        s.current_status = "major_outage"
        s.last_checked_at = now
        db.add(HealthCheckResult(workspace_id=ws_id, service_id=s.id, status="major_outage", detail=str(exc)))
        db.commit()
        ws_manager.broadcast_sync(f"ws:{ws_id}", {"type": "service_health_changed", "service_id": s.id, "status": "major_outage"})
        return {"status": "major_outage", "detail": str(exc)}


@router.post("/services/{service_id}/manual-status")
def set_manual_service_status(
    service_id: int,
    payload: ManualStatusIn,
    auth: AuthContext = Depends(require_responder),
    db: Session = Depends(get_db),
):
    s = db.query(Service).filter(Service.id == service_id, Service.workspace_id == auth.workspace.id).first()
    if not s:
        raise HTTPException(status_code=404, detail="Service not found")
    s.current_status = payload.status
    s.last_checked_at = datetime.now(timezone.utc)
    db.add(
        HealthCheckResult(
            workspace_id=auth.workspace.id,
            service_id=s.id,
            status=payload.status,
            detail=f"Authorized update by {auth.user.name}: {payload.detail}",
        )
    )
    db.commit()
    ws_manager.broadcast_sync(f"ws:{auth.workspace.id}", {"type": "service_health_changed", "service_id": s.id, "status": payload.status})
    return {"ok": True}


@router.get("/status-page")
def get_status_page_overview(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    services = list_services(auth, db)
    incidents = db.query(Incident).filter(Incident.workspace_id == ws_id).order_by(Incident.created_at.desc()).all()
    maint = db.query(MaintenanceAnnouncement).filter(MaintenanceAnnouncement.workspace_id == ws_id).order_by(MaintenanceAnnouncement.starts_at.desc()).all()
    return {
        "services": services,
        "active_incidents": [
            {"id": i.id, "incident_key": i.incident_key, "title": i.title, "severity": i.severity, "status": i.status, "created_at": i.created_at.isoformat()}
            for i in incidents if i.status != "resolved"
        ],
        "previous_incidents": [
            {"id": i.id, "incident_key": i.incident_key, "title": i.title, "severity": i.severity, "status": i.status, "resolved_at": i.resolved_at.isoformat() if i.resolved_at else None}
            for i in incidents if i.status == "resolved"
        ][:20],
        "maintenance": [
            {
                "id": m.id,
                "title": m.title,
                "message": m.message,
                "service_id": m.service_id,
                "starts_at": m.starts_at.isoformat(),
                "ends_at": m.ends_at.isoformat(),
                "status": m.status,
            }
            for m in maint
        ],
    }


class MaintenanceIn(BaseModel):
    title: str
    message: str = ""
    service_id: Optional[int] = None
    starts_at: str
    ends_at: str


@router.post("/maintenance")
def create_maintenance(payload: MaintenanceIn, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    m = MaintenanceAnnouncement(
        workspace_id=auth.workspace.id,
        service_id=payload.service_id,
        title=payload.title,
        message=payload.message,
        starts_at=datetime.fromisoformat(payload.starts_at.replace("Z", "+00:00")),
        ends_at=datetime.fromisoformat(payload.ends_at.replace("Z", "+00:00")),
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return {"id": m.id}


# ---------------- Runbooks ----------------


class RunbookIn(BaseModel):
    code: str
    title: str
    version: str = "1.0"
    application_id: Optional[int] = None
    service_id: Optional[int] = None
    description: str = ""
    prerequisites: list[str] = []
    troubleshooting_steps: list[str] = []
    steps: list[str] = []  # resolution steps
    verification_steps: list[str] = []
    rollback_steps: list[str] = []
    tags: list[str] = []


def _clean_steps(items: list[str]) -> list[str]:
    return [s.strip()[:500] for s in items if s and s.strip()]


@router.get("/runbooks")
def list_runbooks(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    rows = db.query(Runbook).filter(Runbook.workspace_id == ws_id).all()
    apps = {a.id: a.name.strip() for a in db.query(Application).filter(Application.workspace_id == ws_id).all()}
    svcs = {s.id: s.name for s in db.query(Service).filter(Service.workspace_id == ws_id).all()}
    out = []
    for r in rows:
        total = r.success_count + r.failure_count
        eff = round((r.success_count / total) * 100.0, 1) if total > 0 else None
        out.append(
            {
                "id": r.id,
                "code": r.code,
                "version": r.version or "1.0",
                "title": r.title,
                "application_id": r.application_id,
                "application_name": apps.get(r.application_id) if r.application_id else None,
                "service_id": r.service_id,
                "service_name": svcs.get(r.service_id) if r.service_id else None,
                "description": r.description,
                "prerequisites": r.prerequisites_json or [],
                "troubleshooting_steps": r.troubleshooting_steps_json or [],
                "steps": r.steps_json or [],
                "verification_steps": r.verification_steps_json or [],
                "rollback_steps": r.rollback_steps_json or [],
                "tags": r.tags_json or [],
                "success_count": r.success_count,
                "failure_count": r.failure_count,
                "total_runs": total,
                "effectiveness_pct": eff,
            }
        )
    return out


@router.post("/runbooks")
def create_runbook(payload: RunbookIn, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    if payload.application_id is not None:
        if not db.query(Application).filter(Application.id == payload.application_id, Application.workspace_id == ws_id).first():
            raise HTTPException(status_code=404, detail="Application not found in workspace")
    if payload.service_id is not None:
        if not db.query(Service).filter(Service.id == payload.service_id, Service.workspace_id == ws_id).first():
            raise HTTPException(status_code=404, detail="Service not found in workspace")
    r = Runbook(
        workspace_id=ws_id,
        application_id=payload.application_id,
        service_id=payload.service_id,
        code=payload.code.strip(),
        version=payload.version.strip() or "1.0",
        title=payload.title.strip(),
        description=payload.description.strip(),
        prerequisites_json=_clean_steps(payload.prerequisites),
        troubleshooting_steps_json=_clean_steps(payload.troubleshooting_steps),
        steps_json=_clean_steps(payload.steps),
        verification_steps_json=_clean_steps(payload.verification_steps),
        rollback_steps_json=_clean_steps(payload.rollback_steps),
        tags_json=[t.strip() for t in payload.tags if t and t.strip()],
    )
    db.add(r)
    db.commit()
    db.refresh(r)
    return {"id": r.id, "code": r.code, "version": r.version}


@router.put("/runbooks/{runbook_id}")
def update_runbook(runbook_id: int, payload: RunbookIn, auth: AuthContext = Depends(require_responder), db: Session = Depends(get_db)):
    ws_id = auth.workspace.id
    r = db.query(Runbook).filter(Runbook.id == runbook_id, Runbook.workspace_id == ws_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Runbook not found")
    r.code = payload.code.strip()
    r.version = payload.version.strip() or "1.0"
    r.title = payload.title.strip()
    r.application_id = payload.application_id
    r.service_id = payload.service_id
    r.description = payload.description.strip()
    r.prerequisites_json = _clean_steps(payload.prerequisites)
    r.troubleshooting_steps_json = _clean_steps(payload.troubleshooting_steps)
    r.steps_json = _clean_steps(payload.steps)
    r.verification_steps_json = _clean_steps(payload.verification_steps)
    r.rollback_steps_json = _clean_steps(payload.rollback_steps)
    r.tags_json = [t.strip() for t in payload.tags if t and t.strip()]
    db.commit()
    return {"ok": True, "id": r.id}


@router.delete("/runbooks/{runbook_id}")
def delete_runbook(runbook_id: int, auth: AuthContext = Depends(require_admin), db: Session = Depends(get_db)):
    db.query(Runbook).filter(Runbook.id == runbook_id, Runbook.workspace_id == auth.workspace.id).delete()
    db.commit()
    return {"ok": True}
