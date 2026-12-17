import asyncio
from contextlib import asynccontextmanager
import logging
import sentry_sdk
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from app.auth import decode_access_token
from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.models import Incident, WorkspaceMembership
from app.routers import (
    alerts,
    auth,
    catalogs,
    dashboard,
    incidents,
    integrations,
    oncall,
    post_incident,
    twilio_callbacks,
    workflows_metrics,
)
from app.services.oncall_service import oncall_service
from app.ws_manager import ws_manager

logger = logging.getLogger("recallops")
settings = get_settings()

if settings.is_production and settings.jwt_secret == "recallops-dev-local-jwt-secret-change-in-prod":
    logger.warning("SECURITY WARNING: Default JWT_SECRET is set in production! Configure a strong random JWT_SECRET env var.")

if settings.sentry_dsn:
    sentry_sdk.init(
        dsn=settings.sentry_dsn,
        environment=settings.app_env,
        traces_sample_rate=0.2,
    )


def _ensure_additive_columns() -> None:
    """Apply backward-compatible, non-destructive schema additions for SQLite."""
    additions = {
        "users": [
            ("mobile_number", "VARCHAR(40) DEFAULT ''"),
            ("phone_notifications_enabled", "BOOLEAN DEFAULT 0"),
            ("phone_consent", "BOOLEAN DEFAULT 0"),
            ("availability_status", "VARCHAR(30) DEFAULT 'available'"),
        ],
        "applications": [
            ("hindsight_provision_status", "VARCHAR(40) DEFAULT 'not_provisioned'"),
            ("hindsight_provision_error", "TEXT DEFAULT ''"),
            ("hindsight_provisioned_at", "DATETIME"),
        ],
        "runbooks": [
            ("application_id", "INTEGER"),
            ("version", "VARCHAR(30) DEFAULT '1.0'"),
            ("prerequisites_json", "JSON DEFAULT '[]'"),
            ("troubleshooting_steps_json", "JSON DEFAULT '[]'"),
            ("verification_steps_json", "JSON DEFAULT '[]'"),
            ("rollback_steps_json", "JSON DEFAULT '[]'"),
        ],
        "incidents": [
            ("confirmed_root_cause", "TEXT DEFAULT ''"),
            ("root_cause_verified_by", "VARCHAR(120) DEFAULT ''"),
            ("is_simulation", "BOOLEAN DEFAULT 0"),
        ],
        "investigations": [
            ("hindsight_error", "TEXT DEFAULT ''"),
            ("is_simulation", "BOOLEAN DEFAULT 0"),
        ],
        "resolution_attempts": [
            ("is_simulation", "BOOLEAN DEFAULT 0"),
        ],
        "approval_requests": [
            ("execution_status", "VARCHAR(30) DEFAULT 'not_executed'"),
            ("execution_notes", "TEXT DEFAULT ''"),
            ("executed_by", "VARCHAR(120)"),
            ("executed_at", "DATETIME"),
        ],
        "retrospectives": [
            ("root_cause_status", "VARCHAR(40) DEFAULT 'NEEDS_VERIFICATION'"),
            ("is_simulation", "BOOLEAN DEFAULT 0"),
        ],
        "hindsight_memory_refs": [
            ("is_simulation", "BOOLEAN DEFAULT 0"),
        ],
    }
    inspector = inspect(engine)
    dialect = engine.dialect.name
    with engine.begin() as conn:
        for table, cols in additions.items():
            if not inspector.has_table(table):
                continue
            existing = {c["name"] for c in inspector.get_columns(table)}
            for col_name, col_def in cols:
                if col_name not in existing:
                    safe_def = col_def
                    if dialect != "sqlite":
                        safe_def = (
                            safe_def.replace("DATETIME", "TIMESTAMP")
                            .replace("BOOLEAN DEFAULT 0", "BOOLEAN DEFAULT FALSE")
                            .replace("JSON DEFAULT '[]'", "JSON")
                        )
                    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col_name} {safe_def}"))


async def _escalation_loop() -> None:
    while True:
        try:
            await asyncio.sleep(10)
            db = SessionLocal()
            try:
                oncall_service.process_due_escalation_jobs(db)
            finally:
                db.close()
        except asyncio.CancelledError:
            break
        except Exception:
            pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    ws_manager.set_loop(asyncio.get_running_loop())
    Base.metadata.create_all(bind=engine)
    _ensure_additive_columns()
    task = asyncio.create_task(_escalation_loop())
    try:
        yield
    finally:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="RecallOps AI API",
    description="Dynamic Incident Response Platform powered by Vectorize Hindsight, Groq LLM, Sentry, and OpenTelemetry.",
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex.strip() or None,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "RecallOps AI Backend", "version": "2.0.0"}


app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(alerts.router)
app.include_router(oncall.router)
app.include_router(incidents.router)
app.include_router(post_incident.router)
app.include_router(catalogs.router)
app.include_router(workflows_metrics.router)
app.include_router(integrations.router)
app.include_router(twilio_callbacks.router)


def _authorize_ws_channel(channel: str, token: str | None) -> bool:
    if not token:
        return False
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except Exception:
        return False

    db = SessionLocal()
    try:
        if channel.startswith("ws:"):
            ws_id = int(channel.split(":", 1)[1])
            mem = (
                db.query(WorkspaceMembership)
                .filter(WorkspaceMembership.user_id == user_id, WorkspaceMembership.workspace_id == ws_id)
                .first()
            )
            return mem is not None
        if channel.startswith("incident:"):
            inc_id = int(channel.split(":", 1)[1])
            inc = db.query(Incident).filter(Incident.id == inc_id).first()
            if not inc:
                return False
            mem = (
                db.query(WorkspaceMembership)
                .filter(WorkspaceMembership.user_id == user_id, WorkspaceMembership.workspace_id == inc.workspace_id)
                .first()
            )
            return mem is not None
        return False
    except Exception:
        return False
    finally:
        db.close()


@app.websocket("/ws/{channel}")
async def websocket_endpoint(websocket: WebSocket, channel: str):
    token = websocket.query_params.get("token") or websocket.cookies.get("recallops_token")
    if not _authorize_ws_channel(channel, token):
        await websocket.close(code=1008)
        return
    await ws_manager.connect(channel, websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg.strip().lower() == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(channel, websocket)
