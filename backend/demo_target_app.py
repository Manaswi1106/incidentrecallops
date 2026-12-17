"""
Lightweight Local Demonstration Target Service (Port 8090)
Produces real runtime exceptions and emits authentic OpenTelemetry / Sentry events
into RecallOps AI's ingestion endpoints (/api/integrations/otel/ingest/{workspace_id} or
/api/integrations/sentry/webhook/{workspace_id}) as well as Sentry SDK when SENTRY_DSN is set.

Usage:
  .\.venv\Scripts\python.exe -m uvicorn demo_target_app:app --host 127.0.0.1 --port 8090
"""
import hashlib
import hmac
import json
import os
import time
import traceback
from pathlib import Path
import httpx
import sentry_sdk
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException

load_dotenv(Path(__file__).resolve().parent / ".env")

SENTRY_DSN = os.getenv("SENTRY_DSN", "").strip()
if SENTRY_DSN:
    sentry_sdk.init(dsn=SENTRY_DSN, traces_sample_rate=0.2)

app = FastAPI(title="RecallOps Demo Target Service")

STATE = {"degraded": False, "fault_reason": "healthy"}
RECALLOPS_URL = os.getenv("RECALLOPS_URL", "http://127.0.0.1:8001").rstrip("/")
OTEL_TOKEN = os.getenv("OTEL_INGEST_TOKEN", "").strip()
SENTRY_CLIENT_SECRET = os.getenv("SENTRY_CLIENT_SECRET", "").strip()


@app.get("/health")
def health():
    if STATE["degraded"]:
        raise HTTPException(status_code=503, detail=STATE["fault_reason"])
    return {"status": "operational", "service": "demo-target-service"}


@app.post("/recover")
def recover():
    STATE["degraded"] = False
    STATE["fault_reason"] = "healthy"
    return {"status": "recovered"}


@app.post("/trigger-error/{workspace_id}")
def trigger_real_error(workspace_id: int, mode: str = "otel", service_name: str = "demo-target-service"):
    """Executes an actual failing operation, captures the traceback, and emits real telemetry to RecallOps AI / Sentry."""
    STATE["degraded"] = True
    STATE["fault_reason"] = "ConnectionPoolTimeout: Redis connection pool exhausted at checkout_cache.py:48"
    try:
        raise TimeoutError(STATE["fault_reason"])
    except TimeoutError as exc:
        tb = traceback.format_exc()
        sentry_event_id = None
        if SENTRY_DSN:
            sentry_event_id = sentry_sdk.capture_exception(exc)
            sentry_sdk.flush(timeout=3.0)

        headers = {}
        if mode == "sentry":
            payload = {
                "project_slug": service_name,
                "environment": "production",
                "level": "fatal",
                "message": str(exc),
                "stack_trace": tb,
                "event_id": sentry_event_id or "",
            }
            url = f"{RECALLOPS_URL}/api/integrations/sentry/webhook/{workspace_id}"
            raw_bytes = json.dumps(payload).encode("utf-8")
            if SENTRY_CLIENT_SECRET:
                headers["Sentry-Hook-Signature"] = hmac.new(
                    SENTRY_CLIENT_SECRET.encode("utf-8"), raw_bytes, hashlib.sha256
                ).hexdigest()
            headers["Content-Type"] = "application/json"
            r = httpx.post(url, content=raw_bytes, headers=headers, timeout=8.0)
        else:
            now_ns = int(time.time() * 1_000_000_000)
            payload = {
                "resourceLogs": [
                    {
                        "resource": {
                            "attributes": [
                                {"key": "service.name", "value": {"stringValue": service_name}},
                                {"key": "deployment.environment", "value": {"stringValue": "production"}},
                            ]
                        },
                        "scopeLogs": [
                            {
                                "logRecords": [
                                    {
                                        "timeUnixNano": str(now_ns),
                                        "severityText": "FATAL",
                                        "body": {"stringValue": str(exc)},
                                        "attributes": [
                                            {"key": "exception.stacktrace", "value": {"stringValue": tb[:1500]}}
                                        ],
                                    }
                                ]
                            }
                        ],
                    }
                ]
            }
            url = f"{RECALLOPS_URL}/api/integrations/otel/ingest/{workspace_id}"
            if OTEL_TOKEN:
                headers["X-OTel-Token"] = OTEL_TOKEN
            r = httpx.post(url, json=payload, headers=headers, timeout=8.0)

        r.raise_for_status()
        return {"emitted_to": url, "sentry_event_id": sentry_event_id, "response": r.json()}
