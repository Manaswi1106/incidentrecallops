from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Optional
import httpx
from sqlalchemy.orm import Session

from app.config import get_settings, mask_secret
from app.models import Application, HindsightMemoryRef, IntegrationConfig, Service

try:
    from hindsight_client import Hindsight as OfficialHindsightClient
except Exception:  # pragma: no cover
    OfficialHindsightClient = None


_SECRET_PATTERNS = [
    (re.compile(r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{8,}"), r"\1 [REDACTED]"),
    (re.compile(r"\bgsk_[A-Za-z0-9]{10,}\b"), "[REDACTED_GROQ_KEY]"),
    (re.compile(r"\bhindsight-[A-Za-z0-9._\-]{8,}\b"), "[REDACTED_HINDSIGHT_KEY]"),
    (re.compile(r"\bsk-[A-Za-z0-9_\-]{12,}\b"), "[REDACTED_API_KEY]"),
    (
        re.compile(
            r"(?i)(password|passwd|api_key|apikey|secret|client_secret|auth_token|access_token|authorization|cookie|set-cookie)\s*([:=])\s*([^\s,;\"'&]+)"
        ),
        r"\1\2[REDACTED]",
    ),
]


def redact_sensitive_text(text: str) -> str:
    """Scrub API keys, tokens, passwords, and auth headers before retaining incident memories."""
    if not text:
        return ""
    cleaned = text
    for pat, repl in _SECRET_PATTERNS:
        cleaned = pat.sub(repl, cleaned)
    return cleaned


class HindsightService:
    """
    Real Vectorize Hindsight integration using `hindsight-client` and Hindsight REST API.
    Authoritative source: backend/.env (via get_settings()).
    Preserves strict per-workspace & per-application memory bank isolation (`ws-{workspace_id}-app-{slug}`).
    Never simulates memories with local JSON or SQLite when Hindsight is unconfigured or offline.
    """

    def _resolve_credentials(self, db: Session, workspace_id: int) -> tuple[str, str, str]:
        settings = get_settings()
        env_url = settings.hindsight_api_url.strip()
        env_key = settings.hindsight_api_key.strip()

        if env_url:
            return env_url, env_key, "backend/.env"

        cfg = (
            db.query(IntegrationConfig)
            .filter(
                IntegrationConfig.workspace_id == workspace_id,
                IntegrationConfig.provider == "hindsight",
            )
            .first()
        )
        if cfg and cfg.config_json:
            db_url = str(cfg.config_json.get("api_url") or "").strip()
            db_key = str(cfg.config_json.get("api_key") or "").strip()
            if db_url:
                return db_url, db_key, "workspace_db"

        return "", "", "not_configured"

    def get_status(self, db: Session, workspace_id: int, probe: bool = True) -> dict[str, Any]:
        url, api_key, source = self._resolve_credentials(db, workspace_id)
        if not url:
            return {
                "provider": "hindsight",
                "connected": False,
                "status": "not_connected",
                "endpoint": "",
                "source": source,
                "api_key_masked": "",
                "error": "HINDSIGHT_API_URL is not configured in backend/.env.",
            }

        if OfficialHindsightClient is None:
            return {
                "provider": "hindsight",
                "connected": False,
                "status": "error",
                "endpoint": url,
                "source": source,
                "api_key_masked": mask_secret(api_key),
                "error": "hindsight-client package is not installed in the backend environment.",
            }

        if not probe:
            return {
                "provider": "hindsight",
                "connected": True,
                "status": "connected",
                "endpoint": url,
                "source": source,
                "api_key_masked": mask_secret(api_key),
                "error": "",
            }

        try:
            headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
            with httpx.Client(timeout=6.0) as hc:
                health_resp = hc.get(f"{url.rstrip('/')}/health", headers=headers)
                health_resp.raise_for_status()
                banks_resp = hc.get(f"{url.rstrip('/')}/v1/default/banks", headers=headers)
                banks_resp.raise_for_status()
            return {
                "provider": "hindsight",
                "connected": True,
                "status": "connected",
                "endpoint": url,
                "source": source,
                "api_key_masked": mask_secret(api_key),
                "error": "",
            }
        except Exception as exc:
            return {
                "provider": "hindsight",
                "connected": False,
                "status": "error",
                "endpoint": url,
                "source": source,
                "api_key_masked": mask_secret(api_key),
                "error": f"Failed to reach Hindsight at {url}: {exc}",
            }

    def _client(self, db: Session, workspace_id: int) -> tuple[Optional[Any], Optional[str], str, str]:
        url, api_key, _ = self._resolve_credentials(db, workspace_id)
        if not url:
            return None, "Hindsight is Not Connected. Configure HINDSIGHT_API_URL in backend/.env.", "", ""
        if OfficialHindsightClient is None:
            return None, "hindsight-client SDK unavailable.", url, api_key
        kwargs: dict[str, Any] = {"base_url": url}
        if api_key:
            kwargs["api_key"] = api_key
        return OfficialHindsightClient(**kwargs), None, url, api_key

    def _close_client(self, client: Optional[Any]) -> None:
        if client is not None:
            try:
                client.close()
            except Exception:
                pass

    def bank_id_for_app(self, workspace_id: int, app: Optional[Application], fallback_slug: str = "general") -> str:
        if app and app.hindsight_bank_id:
            return app.hindsight_bank_id
        return f"ws-{workspace_id}-app-{fallback_slug}"

    def resolve_incident_bank(
        self,
        db: Session,
        workspace_id: int,
        app: Optional[Application] = None,
        svc: Optional[Service] = None,
    ) -> tuple[str, Optional[Application]]:
        """
        Resolve the authoritative memory bank ID for an incident.
        If an application is linked directly or via the service's parent application,
        ALWAYS use that application's isolated bank ID. Only fall back to workspace-level
        `ws-{ws_id}-app-general` when no application is assigned.
        """
        resolved_app = app
        if resolved_app is None and svc is not None and svc.application_id is not None:
            resolved_app = (
                db.query(Application)
                .filter(Application.id == svc.application_id, Application.workspace_id == workspace_id)
                .first()
            )
        if resolved_app is not None and resolved_app.hindsight_bank_id:
            return resolved_app.hindsight_bank_id, resolved_app
        return f"ws-{workspace_id}-app-general", None

    def bank_exists(self, db: Session, workspace_id: int, bank_id: str) -> tuple[bool, Optional[str]]:
        url, api_key, _ = self._resolve_credentials(db, workspace_id)
        if not url:
            return False, "Hindsight is Not Connected. Configure HINDSIGHT_API_URL in backend/.env."
        headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
        try:
            with httpx.Client(timeout=8.0) as hc:
                resp = hc.get(f"{url.rstrip('/')}/v1/default/banks/{bank_id}/config", headers=headers)
                if resp.status_code == 404:
                    return False, None
                resp.raise_for_status()
                return True, None
        except Exception as exc:
            return False, f"Failed to verify Hindsight bank '{bank_id}': {exc}"

    def ensure_bank(
        self,
        db: Session,
        workspace_id: int,
        bank_id: str,
        app_name: str = "",
        environment: str = "production",
    ) -> dict[str, Any]:
        """Idempotently create or update a memory bank in Hindsight and verify it exists on Cloud."""
        client, err, url, api_key = self._client(db, workspace_id)
        if err or client is None:
            return {
                "ok": False,
                "status": "not_connected",
                "bank_id": bank_id,
                "endpoint": url,
                "error": err or "Hindsight not connected",
            }
        try:
            display_name = app_name.strip() or bank_id
            client.create_bank(
                bank_id=bank_id,
                name=display_name,
                retain_mission=(
                    f"Retain production incident experiences for application '{display_name}' ({environment}): "
                    "incident key, symptoms, errors, telemetry, verified root causes vs AI hypotheses, "
                    "troubleshooting attempts, failed fixes, working fixes, runbook outcomes, and post-mortem lessons."
                ),
                reflect_mission=(
                    f"Analyze recurring root causes, repeated failure modes, effective vs ineffective runbooks, "
                    f"and preventive actions for application '{display_name}' ({environment}) strictly from retained memories."
                ),
                enable_observations=True,
            )
            exists, check_err = self.bank_exists(db, workspace_id, bank_id)
            if check_err:
                return {"ok": False, "status": "failed", "bank_id": bank_id, "endpoint": url, "error": check_err}
            if not exists:
                return {
                    "ok": False,
                    "status": "failed",
                    "bank_id": bank_id,
                    "endpoint": url,
                    "error": f"Bank '{bank_id}' could not be confirmed after provisioning call.",
                }
            return {"ok": True, "status": "provisioned", "bank_id": bank_id, "endpoint": url, "error": ""}
        except Exception as exc:
            return {
                "ok": False,
                "status": "failed",
                "bank_id": bank_id,
                "endpoint": url,
                "error": f"Failed to provision Hindsight bank '{bank_id}': {exc}",
            }
        finally:
            self._close_client(client)

    def _verify_retained_document(
        self, client: Any, bank_id: str, document_id: Optional[str]
    ) -> tuple[Optional[str], bool, int]:
        """Verify memory processing completion in Hindsight and return real Cloud memory/document ID."""
        if not document_id:
            return None, False, 0
        try:
            mem_resp = client.list_memories(bank_id=bank_id, document_id=document_id, limit=10)
            mem_items = getattr(mem_resp, "items", None) or []
            if mem_items:
                real_id = getattr(mem_items[0], "id", None)
                return str(real_id or document_id), True, len(mem_items)
        except Exception:
            pass
        try:
            doc_resp = client.list_documents(bank_id=bank_id, q=document_id, limit=10)
            doc_items = getattr(doc_resp, "items", None) or []
            for doc in doc_items:
                d_id = getattr(doc, "id", None) or getattr(doc, "document_id", None)
                if d_id == document_id:
                    return str(d_id), True, 1
        except Exception:
            pass
        return None, False, 0

    def retain(
        self,
        db: Session,
        workspace_id: int,
        bank_id: str,
        content: str,
        context: str = "incident_experience",
        tags: Optional[list[str]] = None,
        application_id: Optional[int] = None,
        service_id: Optional[int] = None,
        incident_id: Optional[int] = None,
        verified_outcome: bool = False,
        outcome_label: str = "",
        document_id: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
        app_name: str = "",
        environment: str = "production",
        is_simulation: bool = False,
    ) -> dict[str, Any]:
        prefixed = f"[SIMULATION] {content}" if is_simulation and not content.startswith("[SIMULATION]") else content
        clean_content = redact_sensitive_text(prefixed)
        mode_tag = "simulation" if is_simulation else "production"
        all_tags = list(dict.fromkeys([t for t in (tags or []) if t] + [mode_tag, "verified" if verified_outcome else "unverified"]))
        client, err, url, _ = self._client(db, workspace_id)
        if err or client is None:
            ref = HindsightMemoryRef(
                workspace_id=workspace_id,
                bank_id=bank_id,
                operation="retain",
                application_id=application_id,
                service_id=service_id,
                incident_id=incident_id,
                verified_outcome=verified_outcome,
                outcome_label=outcome_label,
                summary_preview=clean_content[:280],
                status="failed",
                error_detail=err or "Hindsight not connected",
                is_simulation=is_simulation,
            )
            db.add(ref)
            db.commit()
            return {"ok": False, "status": "not_connected", "error": err, "bank_id": bank_id}

        try:
            # Ensure target bank exists before retaining so application banks are always initialized
            exists, check_err = self.bank_exists(db, workspace_id, bank_id)
            if check_err:
                raise RuntimeError(check_err)
            if not exists:
                prov = self.ensure_bank(db, workspace_id, bank_id, app_name=app_name, environment=environment)
                if not prov["ok"]:
                    raise RuntimeError(prov["error"] or f"Bank '{bank_id}' could not be provisioned")
                if application_id:
                    app_row = db.query(Application).filter(Application.id == application_id, Application.workspace_id == workspace_id).first()
                    if app_row:
                        app_row.hindsight_provision_status = "provisioned"
                        app_row.hindsight_provision_error = ""
                        app_row.hindsight_provisioned_at = datetime.now(timezone.utc)

            safe_meta = {str(k): str(v) for k, v in (metadata or {}).items() if v is not None and str(v) != ""}
            safe_meta["environment_mode"] = mode_tag
            safe_meta["verified_outcome"] = "true" if verified_outcome else "false"
            if outcome_label:
                safe_meta["outcome"] = outcome_label
            doc_id = document_id or f"ws-{workspace_id}-inc-{incident_id or 'na'}-{context}-{int(datetime.now(timezone.utc).timestamp())}"
            res = client.retain(
                bank_id=bank_id,
                content=clean_content,
                context=context,
                document_id=doc_id,
                metadata=safe_meta,
                tags=all_tags,
                retain_async=False,
            )
            retain_ok = bool(getattr(res, "success", False))
            if not retain_ok:
                raise RuntimeError(f"Hindsight retain returned success=False for document '{doc_id}'")

            real_mem_id, verified_processed, verified_count = self._verify_retained_document(client, bank_id, doc_id)
            if not verified_processed:
                raise RuntimeError(
                    f"Hindsight accepted retain for document '{doc_id}' but memory could not yet be verified in bank '{bank_id}'."
                )

            ref = HindsightMemoryRef(
                workspace_id=workspace_id,
                bank_id=bank_id,
                hindsight_memory_id=real_mem_id,
                operation="retain",
                application_id=application_id,
                service_id=service_id,
                incident_id=incident_id,
                verified_outcome=verified_outcome,
                outcome_label=outcome_label,
                summary_preview=clean_content[:280],
                status="synced",
                is_simulation=is_simulation,
            )
            db.add(ref)
            db.commit()
            return {
                "ok": True,
                "status": "synced",
                "memory_id": real_mem_id,
                "document_id": doc_id,
                "items_count": getattr(res, "items_count", verified_count),
                "processing_verified": verified_processed,
                "bank_id": bank_id,
                "endpoint": url,
                "is_simulation": is_simulation,
            }
        except Exception as exc:
            err_msg = f"Hindsight retain failed on {url}: {exc}"
            ref = HindsightMemoryRef(
                workspace_id=workspace_id,
                bank_id=bank_id,
                operation="retain",
                application_id=application_id,
                service_id=service_id,
                incident_id=incident_id,
                verified_outcome=verified_outcome,
                outcome_label=outcome_label,
                summary_preview=clean_content[:280],
                status="failed",
                error_detail=err_msg,
                is_simulation=is_simulation,
            )
            db.add(ref)
            db.commit()
            return {"ok": False, "status": "error", "error": err_msg, "bank_id": bank_id, "is_simulation": is_simulation}
        finally:
            self._close_client(client)

    def recall(
        self,
        db: Session,
        workspace_id: int,
        bank_id: str,
        query: str,
        limit: int = 8,
        incident_id: Optional[int] = None,
        application_id: Optional[int] = None,
        service_id: Optional[int] = None,
        is_simulation: bool = False,
        service_slug: str = "",
    ) -> dict[str, Any]:
        clean_query = redact_sensitive_text(query)
        client, err, url, _ = self._client(db, workspace_id)
        if err or client is None:
            return {
                "ok": False,
                "status": "not_connected",
                "error": err,
                "bank_id": bank_id,
                "results": [],
                "excluded_simulation_count": 0,
            }

        try:
            res = client.recall(bank_id=bank_id, query=clean_query, max_tokens=4096, budget="mid")
            raw_items = getattr(res, "results", None) or []
            seen_keys: set[str] = set()
            candidates: list[tuple[int, dict[str, Any]]] = []
            excluded_sim = 0

            for item in raw_items:
                text = str(getattr(item, "text", str(item))).strip()
                tags = list(getattr(item, "tags", None) or [])
                meta = dict(getattr(item, "metadata", None) or {}) if getattr(item, "metadata", None) else {}
                doc_id = getattr(item, "document_id", None)
                ctx = getattr(item, "context", None)

                item_is_sim = (
                    "simulation" in [str(t).lower() for t in tags]
                    or meta.get("environment_mode") == "simulation"
                    or text.startswith("[SIMULATION]")
                )
                if not is_simulation and item_is_sim:
                    excluded_sim += 1
                    continue

                dedup_key = f"{doc_id or ''}::{re.sub(r'\\s+', ' ', text[:160].lower())}"
                if dedup_key in seen_keys:
                    continue
                seen_keys.add(dedup_key)

                # Extract real incident ID if present in metadata or text
                inc_match = re.search(r"\bINC-\d+\b", f"{meta.get('incident_key', '')} {text}")
                source_inc_key = meta.get("incident_key") or (inc_match.group(0) if inc_match else None)

                raw_score = getattr(item, "score", None) or getattr(item, "relevance", None) or getattr(item, "weight", None)
                rel_score = round(float(raw_score), 4) if isinstance(raw_score, (int, float)) else None

                verified_flag = (
                    meta.get("verified_outcome") == "true"
                    or "verified" in [str(t).lower() for t in tags]
                    or ctx == "approved_retrospective"
                )
                outcome = meta.get("outcome") or (
                    "succeeded" if "succeeded" in tags else ("failed" if "failed" in tags else ("approved_retrospective" if ctx == "approved_retrospective" else "recorded"))
                )

                priority = 0
                if ctx == "approved_retrospective" or "retrospective" in tags:
                    priority += 3
                if service_slug and (service_slug in tags or meta.get("service") == service_slug or service_slug.lower() in text.lower()):
                    priority += 2
                if verified_flag:
                    priority += 1

                candidates.append(
                    (
                        priority,
                        {
                            "id": str(getattr(item, "id", "")),
                            "type": str(getattr(item, "type", "experience")),
                            "text": text,
                            "context": ctx,
                            "document_id": doc_id,
                            "tags": tags,
                            "metadata": meta,
                            "source_incident_key": source_inc_key,
                            "relevance_score": rel_score,
                            "outcome": outcome,
                            "verified": verified_flag,
                            "is_simulation": item_is_sim,
                            "occurred_at": str(getattr(item, "occurred_at", "") or getattr(item, "occurred_start", "") or ""),
                        },
                    )
                )

            candidates.sort(key=lambda x: x[0], reverse=True)
            items = [it for _, it in candidates[:limit]]

            db.add(
                HindsightMemoryRef(
                    workspace_id=workspace_id,
                    bank_id=bank_id,
                    operation="recall",
                    application_id=application_id,
                    service_id=service_id,
                    incident_id=incident_id,
                    summary_preview=f"Recall query ({len(items)} hits): {clean_query[:180]}",
                    status="synced",
                    is_simulation=is_simulation,
                )
            )
            db.commit()
            return {
                "ok": True,
                "status": "connected",
                "bank_id": bank_id,
                "query": clean_query,
                "results": items,
                "excluded_simulation_count": excluded_sim,
                "endpoint": url,
            }
        except Exception as exc:
            msg = str(exc)
            if "(404)" in msg and "not found" in msg.lower():
                return {
                    "ok": True,
                    "status": "connected",
                    "bank_id": bank_id,
                    "query": clean_query,
                    "results": [],
                    "excluded_simulation_count": 0,
                    "endpoint": url,
                }
            err_msg = f"Hindsight recall failed on {url}: {exc}"
            db.add(
                HindsightMemoryRef(
                    workspace_id=workspace_id,
                    bank_id=bank_id,
                    operation="recall",
                    application_id=application_id,
                    service_id=service_id,
                    incident_id=incident_id,
                    summary_preview=clean_query[:180],
                    status="failed",
                    error_detail=err_msg,
                    is_simulation=is_simulation,
                )
            )
            db.commit()
            return {"ok": False, "status": "error", "error": err_msg, "bank_id": bank_id, "results": [], "excluded_simulation_count": 0}
        finally:
            self._close_client(client)

    def reflect(
        self,
        db: Session,
        workspace_id: int,
        bank_id: str,
        query: str,
        incident_id: Optional[int] = None,
        application_id: Optional[int] = None,
        service_id: Optional[int] = None,
        is_simulation: bool = False,
    ) -> dict[str, Any]:
        clean_query = redact_sensitive_text(query)
        client, err, url, _ = self._client(db, workspace_id)
        if err or client is None:
            return {
                "ok": False,
                "status": "not_connected",
                "error": err,
                "bank_id": bank_id,
                "reflection": "",
                "based_on": [],
                "insufficient_data": False,
            }

        try:
            structured_prompt = (
                f"{clean_query}\n\n"
                "Format your response with clear Markdown headings when supporting memories exist:\n"
                "### Historical Incidents\n"
                "### Recurring Root Causes\n"
                "### Previously Successful Fixes\n"
                "### Previously Failed Fixes\n"
                "### Recommended Runbooks\n"
                "### Preventive Actions\n"
                "Ground every statement strictly in retained memories; do not invent incidents or confidence scores."
            )
            res = client.reflect(bank_id=bank_id, query=structured_prompt, budget="mid", include_facts=True)
            text = str(getattr(res, "text", None) or "").strip()
            based_on_obj = getattr(res, "based_on", None)
            based_on_facts: list[str] = []
            if based_on_obj is not None:
                for attr in ("memories", "mental_models", "directives"):
                    vals = getattr(based_on_obj, attr, None) or []
                    for v in vals:
                        txt = getattr(v, "text", None) or getattr(v, "name", None) or str(v)
                        if txt:
                            based_on_facts.append(str(txt))

            insufficient = (not text) or (len(based_on_facts) == 0)
            db.add(
                HindsightMemoryRef(
                    workspace_id=workspace_id,
                    bank_id=bank_id,
                    operation="reflect",
                    application_id=application_id,
                    service_id=service_id,
                    incident_id=incident_id,
                    summary_preview=(text or "Insufficient historical data")[:280],
                    status="synced",
                    is_simulation=is_simulation,
                )
            )
            db.commit()
            return {
                "ok": True,
                "status": "connected",
                "bank_id": bank_id,
                "reflection": "" if insufficient and len(based_on_facts) == 0 else text,
                "based_on": based_on_facts[:10],
                "insufficient_data": insufficient,
                "endpoint": url,
            }
        except Exception as exc:
            msg = str(exc)
            if "(404)" in msg and "not found" in msg.lower():
                return {
                    "ok": True,
                    "status": "connected",
                    "bank_id": bank_id,
                    "reflection": "",
                    "based_on": [],
                    "insufficient_data": True,
                    "endpoint": url,
                }
            err_msg = f"Hindsight reflect failed on {url}: {exc}"
            db.add(
                HindsightMemoryRef(
                    workspace_id=workspace_id,
                    bank_id=bank_id,
                    operation="reflect",
                    application_id=application_id,
                    service_id=service_id,
                    incident_id=incident_id,
                    summary_preview=clean_query[:180],
                    status="failed",
                    error_detail=err_msg,
                    is_simulation=is_simulation,
                )
            )
            db.commit()
            return {
                "ok": False,
                "status": "error",
                "error": err_msg,
                "bank_id": bank_id,
                "reflection": "",
                "based_on": [],
                "insufficient_data": False,
            }
        finally:
            self._close_client(client)

    def list_memories(self, db: Session, workspace_id: int, bank_id: str, limit: int = 50) -> dict[str, Any]:
        url, api_key, _ = self._resolve_credentials(db, workspace_id)
        if not url:
            return {
                "ok": False,
                "status": "not_connected",
                "error": "HINDSIGHT_API_URL is not configured in backend/.env.",
                "items": [],
            }
        try:
            headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
            with httpx.Client(timeout=8.0) as hc:
                resp = hc.get(
                    f"{url.rstrip('/')}/v1/default/banks/{bank_id}/memories/list",
                    headers=headers,
                    params={"limit": limit},
                )
                if resp.status_code == 404:
                    return {"ok": True, "status": "connected", "items": [], "bank_id": bank_id}
                resp.raise_for_status()
                data = resp.json()
                items = data.get("items") or data.get("results") or (data if isinstance(data, list) else [])
                return {"ok": True, "status": "connected", "items": items, "bank_id": bank_id}
        except Exception as exc:
            return {
                "ok": False,
                "status": "error",
                "error": f"Unable to list Hindsight memories from {url}: {exc}",
                "items": [],
            }


hindsight_service = HindsightService()
