from __future__ import annotations

import re
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth import (
    AuthContext,
    check_rate_limit,
    create_access_token,
    get_current_auth,
    hash_password,
    record_audit,
    verify_password,
)
from app.config import get_settings
from app.database import get_db
from app.models import SeverityDefinition, User, Workspace, WorkspaceMembership
from app.services.twilio_voice_service import validate_phone_e164

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_auth_cookie(response: Response, token: str) -> None:
    s = get_settings()
    is_prod = s.is_production
    response.set_cookie(
        "recallops_token",
        token,
        httponly=True,
        secure=is_prod,
        samesite="none" if is_prod else "lax",
        path="/",
    )


def _clear_auth_cookie(response: Response) -> None:
    s = get_settings()
    is_prod = s.is_production
    response.delete_cookie(
        "recallops_token",
        secure=is_prod,
        samesite="none" if is_prod else "lax",
        path="/",
    )


def _slugify(val: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", val.lower()).strip("-")
    return s or "workspace"


class SignupIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    workspace_name: str = Field(..., min_length=1, max_length=150)
    timezone: str = "UTC"


class LoginIn(BaseModel):
    email: str
    password: str


class CreateWorkspaceIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=150)
    timezone: str = "UTC"


class ProfileUpdateIn(BaseModel):
    name: Optional[str] = None
    timezone: Optional[str] = None
    notification_prefs: Optional[dict] = None
    mobile_number: Optional[str] = None
    phone_notifications_enabled: Optional[bool] = None
    phone_consent: Optional[bool] = None
    availability_status: Optional[str] = None


def _ensure_default_severities(db: Session, workspace_id: int) -> None:
    defaults = [
        ("SEV0", "Critical Outage", "Complete service unavailability or severe customer data risk.", "#991b1b", 5),
        ("SEV1", "Major Incident", "Significant customer-facing degradation across primary flows.", "#c62424", 15),
        ("SEV2", "Partial Degradation", "Isolated or moderate impact with available workaround.", "#d97706", 30),
        ("SEV3", "Minor Issue", "Low-urgency operational defect with minimal customer impact.", "#6d55bd", 120),
    ]
    for code, label, desc, color, sla in defaults:
        db.add(
            SeverityDefinition(
                workspace_id=workspace_id,
                code=code,
                label=label,
                description=desc,
                color=color,
                ack_sla_minutes=sla,
            )
        )


def _auth_payload(db: Session, user: User, active_ws: Workspace, role: str, token: Optional[str] = None) -> dict:
    memberships = (
        db.query(WorkspaceMembership, Workspace)
        .join(Workspace, Workspace.id == WorkspaceMembership.workspace_id)
        .filter(WorkspaceMembership.user_id == user.id)
        .all()
    )
    out = {
        "user": {
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "avatar_color": user.avatar_color,
            "timezone": user.timezone,
            "notification_prefs": user.notification_prefs,
            "mobile_number": user.mobile_number or "",
            "phone_notifications_enabled": bool(user.phone_notifications_enabled),
            "phone_consent": bool(user.phone_consent),
            "availability_status": user.availability_status or "available",
        },
        "workspace": {
            "id": active_ws.id,
            "name": active_ws.name,
            "slug": active_ws.slug,
            "timezone": active_ws.timezone,
            "settings": active_ws.settings_json,
        },
        "role": role,
        "workspaces": [
            {"id": ws.id, "name": ws.name, "slug": ws.slug, "role": m.role}
            for m, ws in memberships
        ],
    }
    if token:
        out["access_token"] = token
    return out


@router.post("/signup")
def signup(payload: SignupIn, request: Request, response: Response, db: Session = Depends(get_db)):
    check_rate_limit(request, 30)
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    user = User(
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        timezone=payload.timezone,
    )
    db.add(user)
    db.flush()

    base_slug = _slugify(payload.workspace_name)
    slug = base_slug
    idx = 1
    while db.query(Workspace).filter(Workspace.slug == slug).first():
        idx += 1
        slug = f"{base_slug}-{idx}"

    ws = Workspace(name=payload.workspace_name.strip(), slug=slug, timezone=payload.timezone)
    db.add(ws)
    db.flush()

    membership = WorkspaceMembership(user_id=user.id, workspace_id=ws.id, role="admin")
    db.add(membership)
    _ensure_default_severities(db, ws.id)
    record_audit(db, ws.id, user, "auth.signup", "workspace", ws.id, f"Created workspace {ws.name}")
    db.commit()
    db.refresh(user)
    db.refresh(ws)

    token = create_access_token(user.id, ws.id, user.email)
    _set_auth_cookie(response, token)
    return _auth_payload(db, user, ws, "admin", token)


@router.post("/login")
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    check_rate_limit(request, 60)
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    membership = (
        db.query(WorkspaceMembership)
        .filter(WorkspaceMembership.user_id == user.id)
        .order_by(WorkspaceMembership.id.asc())
        .first()
    )
    if not membership:
        raise HTTPException(status_code=403, detail="User does not belong to any workspace.")

    ws = db.query(Workspace).filter(Workspace.id == membership.workspace_id).first()
    token = create_access_token(user.id, ws.id, user.email)
    record_audit(db, ws.id, user, "auth.login", "user", user.id, "User signed in")
    db.commit()
    _set_auth_cookie(response, token)
    return _auth_payload(db, user, ws, membership.role, token)


@router.post("/logout")
def logout(response: Response):
    _clear_auth_cookie(response)
    return {"status": "logged_out"}


@router.get("/me")
def get_me(auth: AuthContext = Depends(get_current_auth), db: Session = Depends(get_db)):
    return _auth_payload(db, auth.user, auth.workspace, auth.role)


@router.put("/profile")
def update_profile(
    payload: ProfileUpdateIn,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    if payload.name is not None:
        auth.user.name = payload.name.strip()
    if payload.timezone is not None:
        auth.user.timezone = payload.timezone
    if payload.notification_prefs is not None:
        auth.user.notification_prefs = payload.notification_prefs
    if payload.mobile_number is not None:
        cleaned, phone_err = validate_phone_e164(payload.mobile_number)
        if payload.mobile_number.strip() and phone_err:
            raise HTTPException(status_code=400, detail=phone_err)
        auth.user.mobile_number = cleaned
    if payload.phone_consent is not None:
        auth.user.phone_consent = payload.phone_consent
        if not payload.phone_consent:
            auth.user.phone_notifications_enabled = False
    if payload.phone_notifications_enabled is not None:
        if payload.phone_notifications_enabled and not auth.user.phone_consent:
            raise HTTPException(status_code=400, detail="Explicit consent is required before enabling phone notifications.")
        auth.user.phone_notifications_enabled = payload.phone_notifications_enabled
    if payload.availability_status is not None:
        if payload.availability_status not in {"available", "busy", "offline"}:
            raise HTTPException(status_code=400, detail="Invalid availability status.")
        auth.user.availability_status = payload.availability_status
    record_audit(db, auth.workspace.id, auth.user, "profile.update", "user", auth.user.id, "Updated profile")
    db.commit()
    return _auth_payload(db, auth.user, auth.workspace, auth.role)


@router.post("/workspaces")
def create_workspace(
    payload: CreateWorkspaceIn,
    response: Response,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    base_slug = _slugify(payload.name)
    slug = base_slug
    idx = 1
    while db.query(Workspace).filter(Workspace.slug == slug).first():
        idx += 1
        slug = f"{base_slug}-{idx}"

    ws = Workspace(name=payload.name.strip(), slug=slug, timezone=payload.timezone)
    db.add(ws)
    db.flush()
    db.add(WorkspaceMembership(user_id=auth.user.id, workspace_id=ws.id, role="admin"))
    _ensure_default_severities(db, ws.id)
    record_audit(db, ws.id, auth.user, "workspace.create", "workspace", ws.id, f"Created {ws.name}")
    db.commit()
    db.refresh(ws)

    token = create_access_token(auth.user.id, ws.id, auth.user.email)
    _set_auth_cookie(response, token)
    return _auth_payload(db, auth.user, ws, "admin", token)


@router.post("/workspaces/{workspace_id}/switch")
def switch_workspace(
    workspace_id: int,
    response: Response,
    auth: AuthContext = Depends(get_current_auth),
    db: Session = Depends(get_db),
):
    membership = (
        db.query(WorkspaceMembership)
        .filter(
            WorkspaceMembership.user_id == auth.user.id,
            WorkspaceMembership.workspace_id == workspace_id,
        )
        .first()
    )
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of requested workspace.")
    ws = db.query(Workspace).filter(Workspace.id == workspace_id).first()
    token = create_access_token(auth.user.id, ws.id, auth.user.email)
    _set_auth_cookie(response, token)
    return _auth_payload(db, auth.user, ws, membership.role, token)
