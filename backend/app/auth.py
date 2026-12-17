from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from fastapi import Depends, Header, HTTPException, Request
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import AuditLog, User, Workspace, WorkspaceMembership

settings = get_settings()

# Simple in-memory sliding-window rate limiter per client IP
_RATE_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def check_rate_limit(request: Request, limit_per_minute: int = 120) -> None:
    ip = request.client.host if request.client else "unknown"
    now = time.time()
    q = _RATE_BUCKETS[ip]
    while q and now - q[0] > 60.0:
        q.popleft()
    if len(q) >= limit_per_minute:
        raise HTTPException(status_code=429, detail="Rate limit exceeded")
    q.append(now)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000)
    return f"pbkdf2_sha256$200000${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        alg, iters_s, salt, expected_hex = stored_hash.split("$", 3)
        if alg != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac(
            "sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iters_s)
        )
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def create_access_token(user_id: int, workspace_id: int, email: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "sub": str(user_id),
        "workspace_id": workspace_id,
        "email": email,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(hours=settings.jwt_expire_hours)).timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Session expired. Please sign in again.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid authentication token.")


@dataclass
class AuthContext:
    user: User
    workspace: Workspace
    role: str


def get_current_auth(
    request: Request,
    authorization: Optional[str] = Header(default=None),
    x_workspace_id: Optional[int] = Header(default=None),
    db: Session = Depends(get_db),
) -> AuthContext:
    token: Optional[str] = None
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
    elif request.cookies.get("recallops_token"):
        token = request.cookies.get("recallops_token")

    if not token:
        raise HTTPException(status_code=401, detail="Authentication required.")

    payload = decode_access_token(token)
    user_id = int(payload["sub"])
    ws_id = x_workspace_id or int(payload["workspace_id"])

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User account not found.")

    membership = (
        db.query(WorkspaceMembership)
        .filter(WorkspaceMembership.user_id == user.id, WorkspaceMembership.workspace_id == ws_id)
        .first()
    )
    if not membership:
        raise HTTPException(status_code=403, detail="Access denied for requested workspace.")

    workspace = db.query(Workspace).filter(Workspace.id == ws_id).first()
    if not workspace:
        raise HTTPException(status_code=404, detail="Workspace not found.")

    return AuthContext(user=user, workspace=workspace, role=membership.role)


def require_responder(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
    if auth.role not in ("admin", "responder"):
        raise HTTPException(status_code=403, detail="Responder or Admin role required.")
    return auth


def require_admin(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
    if auth.role != "admin":
        raise HTTPException(status_code=403, detail="Administrator role required.")
    return auth


def record_audit(
    db: Session,
    workspace_id: int,
    user: Optional[User],
    action: str,
    resource_type: str = "",
    resource_id: str = "",
    detail: str = "",
) -> None:
    db.add(
        AuditLog(
            workspace_id=workspace_id,
            user_id=user.id if user else None,
            actor_email=user.email if user else "system",
            action=action,
            resource_type=resource_type,
            resource_id=str(resource_id),
            detail=detail,
        )
    )
