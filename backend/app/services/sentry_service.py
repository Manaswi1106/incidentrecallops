from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
import httpx
from sqlalchemy.orm import Session

from app.config import get_settings, mask_secret
from app.models import (
    Alert,
    AlertGroupingRule,
    AlertRoute,
    AlertSource,
    AlertUrgencyRule,
    IntegrationConfig,
    Service,
)


class MonitoringIngestionService:
    """
    Handles real Sentry webhooks, Sentry REST API polling, OpenTelemetry OTLP/JSON ingestion
    (e.g., Astronomy Shop / opentelemetry-demo), deduplication, grouping, urgency, and routing.
    backend/.env is the authoritative configuration source.
    """

    def _resolve_sentry_cfg(self, db: Session, workspace_id: int) -> dict[str, str]:
        settings = get_settings()
        row = (
            db.query(IntegrationConfig)
            .filter(IntegrationConfig.workspace_id == workspace_id, IntegrationConfig.provider == "sentry")
            .first()
        )
        cfg = dict(row.config_json or {}) if row else {}

        env_token = (settings.sentry_auth_token or "").strip()
        env_org = (settings.sentry_org_slug or "").strip()
        env_proj = (settings.sentry_project_slug or "").strip()
        env_secret = (settings.sentry_client_secret or "").strip()

        auth_token = env_token or str(cfg.get("auth_token") or "").strip()
        org_slug = env_org or str(cfg.get("org_slug") or "").strip()
        project_slug = env_proj or str(cfg.get("project_slug") or "").strip()
        client_secret = env_secret or str(cfg.get("client_secret") or "").strip()

        if env_token or (env_org and env_proj):
            source = "backend/.env"
        elif auth_token or (org_slug and project_slug):
            source = "workspace_db"
        else:
            source = "not_configured"

        return {
            "auth_token": auth_token,
            "org_slug": org_slug,
            "project_slug": project_slug,
            "client_secret": client_secret,
            "source": source,
        }

    def get_sentry_status(self, db: Session, workspace_id: int, probe: bool = True) -> dict[str, Any]:
        c = self._resolve_sentry_cfg(db, workspace_id)
        has_creds = bool(c["auth_token"] and c["org_slug"] and c["project_slug"])
        base = {
            "provider": "sentry",
            "source": c["source"],
            "org_slug": c["org_slug"],
            "project_slug": c["project_slug"],
            "auth_token_masked": mask_secret(c["auth_token"]),
            "webhook_endpoint": f"/api/integrations/sentry/webhook/{workspace_id}",
        }
        if not has_creds:
            return {
                **base,
                "connected": False,
                "status": "not_connected",
                "error": "Sentry API credentials are not configured in backend/.env (SENTRY_AUTH_TOKEN, SENTRY_ORG_SLUG, SENTRY_PROJECT_SLUG).",
            }
        if not probe:
            return {**base, "connected": True, "status": "connected", "error": ""}

        url = f"https://sentry.io/api/0/projects/{c['org_slug']}/{c['project_slug']}/"
        try:
            with httpx.Client(timeout=5.0) as hc:
                r = hc.get(url, headers={"Authorization": f"Bearer {c['auth_token']}"})
            if 200 <= r.status_code < 300:
                return {**base, "connected": True, "status": "connected", "error": ""}
            return {
                **base,
                "connected": False,
                "status": "error",
                "error": f"Sentry API returned HTTP {r.status_code}: {r.text[:200]}",
            }
        except Exception as exc:
            return {
                **base,
                "connected": False,
                "status": "error",
                "error": f"Sentry connectivity check failed: {exc}",
            }

    def resolve_otel_cfg(self, db: Session, workspace_id: int) -> dict[str, str]:
        settings = get_settings()
        row = (
            db.query(IntegrationConfig)
            .filter(IntegrationConfig.workspace_id == workspace_id, IntegrationConfig.provider == "otel")
            .first()
        )
        cfg = dict(row.config_json or {}) if row else {}
        env_token = (settings.otel_ingest_token or "").strip()
        db_token = str(cfg.get("ingest_token") or "").strip()
        ingest_token = env_token or db_token
        if env_token:
            source = "backend/.env"
        elif db_token:
            source = "workspace_db"
        else:
            source = "not_configured"
        return {"ingest_token": ingest_token, "source": source}

    def get_otel_status(self, db: Session, workspace_id: int) -> dict[str, Any]:
        c = self.resolve_otel_cfg(db, workspace_id)
        connected = bool(c["ingest_token"])
        return {
            "provider": "otel",
            "connected": connected,
            "status": "connected" if connected else "not_connected",
            "source": c["source"],
            "ingest_token_masked": mask_secret(c["ingest_token"]),
            "ingest_endpoint": f"/api/integrations/otel/ingest/{workspace_id}",
            "error": ""
            if connected
            else "OTEL_INGEST_TOKEN is not configured in backend/.env.",
        }

    def verify_sentry_signature(
        self, db: Session, workspace_id: int, body_bytes: bytes, signature_header: Optional[str]
    ) -> bool:
        c = self._resolve_sentry_cfg(db, workspace_id)
        secret = c["client_secret"]
        if not secret:
            return True
        if not signature_header:
            return False
        digest = hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
        return hmac.compare_digest(digest, signature_header.strip())

    def parse_sentry_payload(self, payload: dict[str, Any]) -> dict[str, Any]:
        data = payload.get("data", {})
        issue = data.get("issue") or data.get("event") or payload
        title = str(issue.get("title") or payload.get("message") or "Sentry Alert").strip()
        culprit = str(issue.get("culprit") or issue.get("metadata", {}).get("filename") or "")
        project_slug = (
            issue.get("project", {}).get("slug")
            if isinstance(issue.get("project"), dict)
            else payload.get("project_slug")
        ) or payload.get("service_slug") or ""
        environment = str(issue.get("environment") or payload.get("environment") or "production")
        level = str(issue.get("level") or payload.get("level") or "error").lower()
        stack_trace = str(issue.get("stacktrace") or payload.get("stack_trace") or "")
        ext_id = str(issue.get("id") or issue.get("eventID") or payload.get("event_id") or "")
        sig = hashlib.sha256(f"sentry:{project_slug}:{title}:{culprit}".encode("utf-8")).hexdigest()[:24]
        return {
            "title": title[:240],
            "description": f"Sentry issue in {project_slug or 'unmapped service'} ({culprit or 'unknown culprit'})",
            "service_slug": str(project_slug),
            "environment": environment,
            "level": level,
            "error_message": title,
            "stack_trace": stack_trace,
            "fingerprint": ext_id or sig,
            "source": "sentry",
            "raw": payload,
        }

    def parse_otel_payload(self, payload: dict[str, Any]) -> list[dict[str, Any]]:
        """
        Parse OpenTelemetry OTLP/JSON logs or spans (compatible with opentelemetry-demo / Astronomy Shop)
        into normalized error alert candidates.
        """
        events: list[dict[str, Any]] = []
        # Simple direct JSON format or OTLP resourceLogs / resourceSpans
        resource_logs = payload.get("resourceLogs") or []
        for rl in resource_logs:
            attrs = {a.get("key"): a.get("value", {}).get("stringValue", "") for a in rl.get("resource", {}).get("attributes", [])}
            svc = attrs.get("service.name", "otel-service")
            env = attrs.get("deployment.environment", "production")
            for sl in rl.get("scopeLogs", []):
                for rec in sl.get("logRecords", []):
                    sev = str(rec.get("severityText") or "ERROR").upper()
                    body = str(rec.get("body", {}).get("stringValue") or "OTel error log")
                    if sev in ("ERROR", "FATAL", "CRITICAL"):
                        sig = hashlib.sha256(f"otel:{svc}:{body[:120]}".encode("utf-8")).hexdigest()[:24]
                        events.append(
                            {
                                "title": f"[{svc}] {body[:200]}",
                                "description": f"OpenTelemetry {sev} from {svc} ({env})",
                                "service_slug": svc,
                                "environment": env,
                                "level": "fatal" if sev in ("FATAL", "CRITICAL") else "error",
                                "error_message": body,
                                "stack_trace": str(rec.get("attributes") or ""),
                                "fingerprint": sig,
                                "source": "opentelemetry",
                                "raw": rec,
                            }
                        )

        resource_spans = payload.get("resourceSpans") or []
        for rs in resource_spans:
            attrs = {a.get("key"): a.get("value", {}).get("stringValue", "") for a in rs.get("resource", {}).get("attributes", [])}
            svc = attrs.get("service.name", "otel-service")
            env = attrs.get("deployment.environment", "production")
            for ss in rs.get("scopeSpans", []):
                for sp in ss.get("spans", []):
                    st = sp.get("status") or {}
                    code = st.get("code")
                    s_ns = int(sp.get("startTimeUnixNano") or 0)
                    e_ns = int(sp.get("endTimeUnixNano") or 0)
                    dur_ms = round((e_ns - s_ns) / 1_000_000.0, 2) if e_ns > s_ns > 0 else None
                    sp_name = str(sp.get("name") or "span")
                    if code == 2 or str(code).upper() == "STATUS_CODE_ERROR" or (dur_ms is not None and dur_ms > 2000):
                        msg = str(st.get("message") or (f"High latency on {sp_name} ({dur_ms}ms)" if dur_ms else f"Error span in {sp_name}"))
                        sig = hashlib.sha256(f"otel-span:{svc}:{sp_name}:{msg[:100]}".encode("utf-8")).hexdigest()[:24]
                        events.append(
                            {
                                "title": f"[{svc}] {msg[:200]}",
                                "description": f"OpenTelemetry span '{sp_name}' ({env})" + (f" latency {dur_ms}ms" if dur_ms else ""),
                                "service_slug": svc,
                                "environment": env,
                                "level": "error" if code in (2, "STATUS_CODE_ERROR") else "warning",
                                "error_message": msg,
                                "stack_trace": f"span={sp_name} latency_ms={dur_ms} trace_id={sp.get('traceId', '')}",
                                "fingerprint": sig,
                                "source": "opentelemetry",
                                "raw": sp,
                            }
                        )

        if not events and payload.get("service_name"):
            svc = str(payload["service_name"])
            err = str(payload.get("error_message") or payload.get("title") or "OpenTelemetry Exception")
            env = str(payload.get("environment") or "production")
            sig = hashlib.sha256(f"otel:{svc}:{err[:120]}".encode("utf-8")).hexdigest()[:24]
            events.append(
                {
                    "title": f"[{svc}] {err[:200]}",
                    "description": f"OpenTelemetry signal from {svc} ({env})",
                    "service_slug": svc,
                    "environment": env,
                    "level": str(payload.get("level") or "error"),
                    "error_message": err,
                    "stack_trace": str(payload.get("stack_trace") or ""),
                    "fingerprint": str(payload.get("fingerprint") or sig),
                    "source": "opentelemetry",
                    "raw": payload,
                }
            )
        return events

    def ingest_normalized_alert(
        self,
        db: Session,
        workspace_id: int,
        data: dict[str, Any],
        source_id: Optional[int] = None,
    ) -> tuple[Alert, bool]:
        """
        Deduplicate by fingerprint, apply grouping rules, evaluate urgency rules, and route to responder.
        Returns (Alert, is_new).
        """
        now = datetime.now(timezone.utc)
        service_obj = None
        if data.get("service_slug"):
            service_obj = (
                db.query(Service)
                .filter(Service.workspace_id == workspace_id, Service.slug == data["service_slug"])
                .first()
            )

        # 1. Deduplicate against open alert with same fingerprint
        existing = (
            db.query(Alert)
            .filter(
                Alert.workspace_id == workspace_id,
                Alert.fingerprint == data["fingerprint"],
                Alert.status.in_(["triggered", "acknowledged", "escalated"]),
            )
            .first()
        )
        if existing:
            existing.occurrence_count += 1
            if data.get("stack_trace"):
                existing.stack_trace = data["stack_trace"]
            db.commit()
            db.refresh(existing)
            return existing, False

        # 2. Evaluate urgency rules
        urgency = "high" if data.get("level") in ("fatal", "critical") else "medium"
        rules = (
            db.query(AlertUrgencyRule)
            .filter(AlertUrgencyRule.workspace_id == workspace_id, AlertUrgencyRule.enabled.is_(True))
            .all()
        )
        for r in rules:
            val = ""
            if r.match_field == "level":
                val = str(data.get("level", ""))
            elif r.match_field == "environment":
                val = str(data.get("environment", ""))
            elif r.match_field == "title_contains":
                val = str(data.get("title", ""))
            if r.match_field == "title_contains" and r.match_value.lower() in val.lower():
                urgency = r.urgency
                break
            elif val.lower() == r.match_value.lower():
                urgency = r.urgency
                break

        # 3. Evaluate grouping rules
        group_leader_id = None
        g_rules = (
            db.query(AlertGroupingRule)
            .filter(AlertGroupingRule.workspace_id == workspace_id, AlertGroupingRule.enabled.is_(True))
            .all()
        )
        for gr in g_rules:
            window_start = now - timedelta(minutes=gr.time_window_minutes or 15)
            q = db.query(Alert).filter(
                Alert.workspace_id == workspace_id,
                Alert.status.in_(["triggered", "acknowledged"]),
                Alert.created_at >= window_start,
                Alert.group_leader_id.is_(None),
            )
            if gr.group_by_service and service_obj:
                q = q.filter(Alert.service_id == service_obj.id)
            if gr.group_by_environment:
                q = q.filter(Alert.environment == data.get("environment", "production"))
            leader = q.order_by(Alert.created_at.asc()).first()
            if leader:
                group_leader_id = leader.id
                break

        # 4. Evaluate routes for assigned responder
        assigned_user_id = None
        routes = (
            db.query(AlertRoute)
            .filter(AlertRoute.workspace_id == workspace_id, AlertRoute.enabled.is_(True))
            .all()
        )
        for rt in routes:
            if rt.match_service_id and (not service_obj or rt.match_service_id != service_obj.id):
                continue
            if rt.match_urgency and rt.match_urgency != urgency:
                continue
            if rt.target_user_id:
                assigned_user_id = rt.target_user_id
                break

        count = db.query(Alert).filter(Alert.workspace_id == workspace_id).count()
        alert_key = f"ALR-{1001 + count}"

        alert = Alert(
            workspace_id=workspace_id,
            alert_key=alert_key,
            title=data["title"],
            description=data.get("description", ""),
            source=data.get("source", "webhook"),
            source_id=source_id,
            service_id=service_obj.id if service_obj else None,
            environment=data.get("environment", "production"),
            urgency=urgency,
            status="triggered",
            fingerprint=data["fingerprint"],
            group_leader_id=group_leader_id,
            assigned_responder_id=assigned_user_id,
            error_message=data.get("error_message", ""),
            stack_trace=data.get("stack_trace", ""),
            raw_payload_json=data.get("raw", {}),
        )
        db.add(alert)
        if source_id:
            src = db.query(AlertSource).filter(AlertSource.id == source_id).first()
            if src:
                src.last_event_at = now
        db.commit()
        db.refresh(alert)
        return alert, True

    async def poll_sentry_issues(self, db: Session, workspace_id: int, limit: int = 10) -> dict[str, Any]:
        c = self._resolve_sentry_cfg(db, workspace_id)
        if not (c["auth_token"] and c["org_slug"] and c["project_slug"]):
            return {
                "ok": False,
                "status": "not_connected",
                "error": "Sentry API credentials are not configured.",
                "ingested": [],
            }
        url = f"https://sentry.io/api/0/projects/{c['org_slug']}/{c['project_slug']}/issues/"
        headers = {"Authorization": f"Bearer {c['auth_token']}"}
        try:
            async with httpx.AsyncClient(timeout=12.0) as hc:
                resp = await hc.get(url, headers=headers, params={"query": "is:unresolved", "limit": limit})
                resp.raise_for_status()
                issues = resp.json()
                ingested = []
                for issue in issues:
                    issue_id = issue.get("id")
                    if issue_id and not issue.get("stacktrace"):
                        try:
                            ev_resp = await hc.get(
                                f"https://sentry.io/api/0/issues/{issue_id}/events/latest/",
                                headers=headers,
                            )
                            if ev_resp.status_code == 200:
                                ev_json = ev_resp.json()
                                frames_txt = []
                                for ent in ev_json.get("entries", []):
                                    if ent.get("type") == "exception":
                                        for val in (ent.get("data") or {}).get("values", []):
                                            frames_txt.append(f"{val.get('type')}: {val.get('value')}")
                                            for fr in ((val.get("stacktrace") or {}).get("frames") or [])[-8:]:
                                                frames_txt.append(
                                                    f"  at {fr.get('filename') or fr.get('module')}:{fr.get('lineNo')} in {fr.get('function')}"
                                                )
                                if frames_txt:
                                    issue["stacktrace"] = "\n".join(frames_txt)
                        except Exception:
                            pass
                    parsed = self.parse_sentry_payload({"data": {"issue": issue}})
                    alr, is_new = self.ingest_normalized_alert(db, workspace_id, parsed)
                    ingested.append({"alert_key": alr.alert_key, "title": alr.title, "is_new": is_new})
            return {"ok": True, "status": "connected", "ingested": ingested}
        except Exception as exc:
            return {"ok": False, "status": "error", "error": f"Sentry polling failed: {exc}", "ingested": []}


monitoring_service = MonitoringIngestionService()
