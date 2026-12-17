from pathlib import Path
from typing import Optional
from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parent.parent.parent
ENV_FILE_PATH = ROOT_DIR / "backend" / ".env"


class Settings(BaseSettings):
    """Application settings loaded authoritatively from backend/.env and OS environment variables."""

    app_env: str = "development"
    backend_host: str = "127.0.0.1"
    backend_port: int = 8001
    database_url: str = f"sqlite:///{(ROOT_DIR / 'backend' / 'recallops.db').as_posix()}"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    cors_origin_regex: str = ""
    jwt_secret: str = "recallops-dev-local-jwt-secret-change-in-prod"
    jwt_expire_hours: int = 24

    groq_api_key: str = ""
    groq_model: str = "openai/gpt-oss-120b"

    hindsight_api_url: str = ""
    hindsight_api_key: str = ""

    sentry_auth_token: str = ""
    sentry_org_slug: str = ""
    sentry_project_slug: str = ""
    sentry_client_secret: str = ""
    sentry_dsn: str = ""

    otel_ingest_token: str = ""

    slack_webhook_url: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from_email: str = ""
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    public_backend_url: str = ""
    band_api_key: str = ""

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() == "production"

    @property
    def resolved_database_url(self) -> str:
        url = (self.database_url or "").strip()
        if url.startswith("postgres://"):
            return "postgresql://" + url[len("postgres://"):]
        return url


_CACHED_SETTINGS: Optional[Settings] = None
_CACHED_MTIME: Optional[float] = None


def get_settings() -> Settings:
    """Return Settings, automatically reloading if backend/.env is modified on disk."""
    global _CACHED_SETTINGS, _CACHED_MTIME
    mtime = ENV_FILE_PATH.stat().st_mtime if ENV_FILE_PATH.exists() else None
    if _CACHED_SETTINGS is None or mtime != _CACHED_MTIME:
        _CACHED_SETTINGS = Settings()
        _CACHED_MTIME = mtime
    return _CACHED_SETTINGS


def mask_secret(val: str) -> str:
    if not val or len(val) < 6:
        return "••••" if val else ""
    return f"••••{val[-4:]}"
