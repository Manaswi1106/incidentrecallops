from __future__ import annotations

import math
import re
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Optional
import httpx
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApprovalRequest,
    DeveloperNote,
    EscalationPolicy,
    HealthCheckResult,
    Incident,
    IncidentEvent,
    Investigation,
    ResolutionAttempt,
    Retrospective,
    Runbook,
    Service,
    SeverityDefinition,
)
from app.services.groq_service import groq_service
from app.services.hindsight_service import hindsight_service, redact_sensitive_text
from app.services.workflow_engine import workflow_engine
from app.ws_manager import ws_manager


def _tokens(text: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9_-]+", text.lower()) if len(t) > 2]


class IncidentEngine:
    """
    Orchestrates the 14-step incident response & AI investigation pipeline:
    1. Receive incident -> assign key -> log event -> trigger workflows
    2. Retrieve RAG runbooks from catalog + recall/reflect from Vectorize Hindsight
    3. Call Groq LLM for structured investigation (never fabricated when unconfigured)
    4. Queue consequential recommendations for human approval
    5. Verify recovery via configured health endpoint
    6. Retain resolution outcomes & approved retrospectives to Vectorize Hindsight
    """

    def next_incident_key(self, db: Session, workspace_id: int) -> str:
        cnt = db.query(Incident).filter(Incident.workspace_id == workspace_id).count()
        num = 1001 + cnt
        while (
            db.query(Incident)
            .filter(Incident.workspace_id == workspace_id, Incident.incident_key == f"INC-{num}")
            .first()
        ):
            num += 1
        return f"INC-{num}"

    def retrieve_rag_runbooks(
        self,
        db: Session,
        workspace_id: int,
        query: str,
        service_id: Optional[int] = None,
        hindsight_memories: Optional[list[dict[str, Any]]] = None,
        limit: int = 4,
    ) -> list[dict[str, Any]]:
        runbooks = db.query(Runbook).filter(Runbook.workspace_id == workspace_id).all()
        if not runbooks:
            return []
        q_toks = Counter(_tokens(query))
        mem_list = hindsight_memories or []
        mem_blob = " ".join(str(m.get("text") or "") for m in mem_list).lower()
        scored = []
        for rb in runbooks:
            doc_toks = Counter(_tokens(f"{rb.code} {rb.title} {rb.description} {' '.join(rb.tags_json or [])}"))
            overlap = sum(min(q_toks[t], doc_toks[t]) for t in q_toks)
            svc_bonus = 2.5 if service_id and rb.service_id == service_id else 0.0
            total_runs = rb.success_count + rb.failure_count
            eff = round((rb.success_count / total_runs) * 100, 1) if total_runs > 0 else None
            hist_bonus = (rb.success_count * 1.2) - (rb.failure_count * 0.4)
            code_l = (rb.code or "").lower()
            title_l = (rb.title or "").lower()
            matched_mems = [
                m for m in mem_list
                if (code_l and code_l in str(m.get("text") or "").lower())
                or (title_l and title_l in str(m.get("text") or "").lower())
            ]
            hindsight_hit = bool(matched_mems)
            warnings = [
                f"Historical failed attempt noted in {m.get('source_incident_key') or 'prior incident'} — review differences before skipping or retrying."
                for m in matched_mems
                if m.get("outcome") == "failed"
            ]
            if not warnings and rb.failure_count > 0:
                warnings.append(
                    f"Prior failure history: {rb.failure_count} failed / {rb.success_count} succeeded recorded run(s) — verify against current incident evidence."
                )
            mem_bonus = 1.5 if hindsight_hit else 0.0
            score = overlap + svc_bonus + hist_bonus + mem_bonus
            scored.append(
                (
                    score,
                    {
                        "id": rb.id,
                        "code": rb.code,
                        "version": rb.version or "1.0",
                        "title": rb.title,
                        "description": rb.description,
                        "prerequisites": rb.prerequisites_json or [],
                        "troubleshooting_steps": rb.troubleshooting_steps_json or [],
                        "steps": rb.steps_json or [],
                        "verification_steps": rb.verification_steps_json or [],
                        "rollback_steps": rb.rollback_steps_json or [],
                        "success_count": rb.success_count,
                        "failure_count": rb.failure_count,
                        "total_runs": total_runs,
                        "effectiveness_pct": eff,
                        "matched_in_hindsight": hindsight_hit,
                        "hindsight_warnings": warnings[:2],
                    },
                )
            )
        scored.sort(key=lambda x: x[0], reverse=True)
        return [item for _, item in scored[:limit]]

    def create_incident(
        self,
        db: Session,
        workspace_id: int,
        title: str,
        description: str,
        severity: str = "SEV2",
        source: str = "manual",
        service_id: Optional[int] = None,
        application_id: Optional[int] = None,
        environment: str = "production",
        commander_id: Optional[int] = None,
        error_message: str = "",
        stack_trace: str = "",
        actor_name: str = "System",
        auto_investigate: bool = True,
        is_simulation: bool = False,
    ) -> Incident:
        svc = db.query(Service).filter(Service.id == service_id, Service.workspace_id == workspace_id).first() if service_id else None
        app = None
        if svc and svc.application_id:
            app = db.query(Application).filter(Application.id == svc.application_id, Application.workspace_id == workspace_id).first()
        elif application_id:
            app = db.query(Application).filter(Application.id == application_id, Application.workspace_id == workspace_id).first()

        inc_key = self.next_incident_key(db, workspace_id)
        incident = Incident(
            workspace_id=workspace_id,
            incident_key=inc_key,
            title=title,
            description=description,
            severity=severity,
            status="investigating",
            source=source,
            service_id=svc.id if svc else None,
            application_id=app.id if app else None,
            team_id=svc.team_id if svc else None,
            environment=environment,
            commander_id=commander_id,
            error_message=error_message,
            stack_trace=stack_trace,
            is_simulation=is_simulation,
        )
        db.add(incident)
        db.commit()
        db.refresh(incident)

        db.add(
            IncidentEvent(
                workspace_id=workspace_id,
                incident_id=incident.id,
                event_type="created",
                actor_name=actor_name,
                title=f"Incident {inc_key} created ({severity})",
                detail=description,
            )
        )
        db.commit()

        workflow_engine.execute_trigger(
            db=db,
            workspace_id=workspace_id,
            trigger_type="incident_created",
            entity_ref=inc_key,
            context={
                "incident_id": incident.id,
                "severity": severity,
                "service_slug": svc.slug if svc else "",
                "application_id": app.id if app else None,
                "title": title,
                "error_message": error_message,
            },
        )

        if auto_investigate:
            self.run_ai_investigation(db, workspace_id, incident)

        # Auto-enqueue matching EscalationPolicy for team or severity
        if not is_simulation:
            sev_def = (
                db.query(SeverityDefinition)
                .filter(SeverityDefinition.workspace_id == workspace_id, SeverityDefinition.code == severity)
                .first()
            )
            pol = None
            if sev_def and sev_def.escalation_policy_id:
                pol = db.query(EscalationPolicy).filter(EscalationPolicy.id == sev_def.escalation_policy_id).first()
            if not pol and incident.team_id:
                pol = (
                    db.query(EscalationPolicy)
                    .filter(EscalationPolicy.workspace_id == workspace_id, EscalationPolicy.team_id == incident.team_id)
                    .first()
                )
            if pol:
                from app.services.oncall_service import oncall_service
                oncall_service.enqueue_escalation(db, workspace_id, incident, pol)

        ws_manager.broadcast_sync(
            f"ws:{workspace_id}",
            {"type": "incident_created", "incident_id": incident.id, "incident_key": incident.incident_key},
        )
        db.refresh(incident)
        return incident

    def run_ai_investigation(self, db: Session, workspace_id: int, incident: Incident) -> Investigation:
        svc = db.query(Service).filter(Service.id == incident.service_id, Service.workspace_id == workspace_id).first() if incident.service_id else None
        direct_app = (
            db.query(Application).filter(Application.id == incident.application_id, Application.workspace_id == workspace_id).first()
            if incident.application_id
            else None
        )
        bank_id, app = hindsight_service.resolve_incident_bank(db, workspace_id, direct_app, svc)
        if app and incident.application_id != app.id:
            incident.application_id = app.id
            db.commit()

        clean_err = redact_sensitive_text(incident.error_message or "")
        clean_trace = redact_sensitive_text(incident.stack_trace or "")
        is_sim = bool(incident.is_simulation)
        query = f"{incident.title} {clean_err} {svc.name if svc else ''} {app.name.strip() if app else ''} {incident.environment}"

        recall_res = hindsight_service.recall(
            db=db,
            workspace_id=workspace_id,
            bank_id=bank_id,
            query=query,
            incident_id=incident.id,
            application_id=app.id if app else None,
            service_id=svc.id if svc else None,
            is_simulation=is_sim,
            service_slug=svc.slug if svc else "",
        )
        reflect_res = hindsight_service.reflect(
            db=db,
            workspace_id=workspace_id,
            bank_id=bank_id,
            query=f"Summarize recurring root causes, working fixes, runbooks, and failed fixes for: {query}",
            incident_id=incident.id,
            application_id=app.id if app else None,
            service_id=svc.id if svc else None,
            is_simulation=is_sim,
        )
        rag_runbooks = self.retrieve_rag_runbooks(
            db,
            workspace_id,
            query,
            incident.service_id,
            hindsight_memories=recall_res.get("results", []),
        )

        hs_err = recall_res.get("error", "") or (reflect_res.get("error", "") if not reflect_res.get("ok") else "")
        hs_status_label = recall_res.get("status", "not_connected")
        if not app:
            hs_status_label = f"{hs_status_label} (no application assigned; using workspace general bank)"

        groq_res = groq_service.investigate_incident(
            db=db,
            workspace_id=workspace_id,
            incident_data={
                "incident_key": incident.incident_key,
                "title": incident.title,
                "severity": incident.severity,
                "is_simulation": is_sim,
                "application_name": app.name.strip() if app else "Unassigned",
                "hindsight_bank_id": bank_id,
                "hindsight_status": hs_status_label,
                "service_name": svc.name if svc else "Unmapped",
                "environment": incident.environment,
                "description": incident.description,
                "error_message": clean_err,
                "stack_trace": clean_trace,
                "engineer_confirmed_root_cause": incident.confirmed_root_cause or "",
            },
            hindsight_memories=recall_res.get("results", []),
            hindsight_reflection=reflect_res.get("reflection", ""),
            rag_runbooks=rag_runbooks,
        )

        if not groq_res["ok"]:
            inv = Investigation(
                workspace_id=workspace_id,
                incident_id=incident.id,
                status="unconfigured" if "Not Connected" in groq_res["error"] else "error",
                provider_model=groq_res.get("model", ""),
                hindsight_bank_id=bank_id,
                hindsight_status=recall_res.get("status", "not_connected"),
                hindsight_error=hs_err,
                hindsight_memories_json=recall_res.get("results", []),
                hindsight_reflection=reflect_res.get("reflection", ""),
                rag_runbooks_json=rag_runbooks,
                error_detail=groq_res["error"],
                is_simulation=is_sim,
            )
            db.add(inv)
            db.add(
                IncidentEvent(
                    workspace_id=workspace_id,
                    incident_id=incident.id,
                    event_type="investigation_error",
                    actor_name="RecallOps AI SRE",
                    title="AI Investigation could not complete",
                    detail=groq_res["error"],
                )
            )
            db.commit()
            db.refresh(inv)
            return inv

        data = groq_res["data"]
        inv = Investigation(
            workspace_id=workspace_id,
            incident_id=incident.id,
            status="completed",
            provider_model=groq_res["model"],
            hindsight_bank_id=bank_id,
            hindsight_status=recall_res.get("status", "not_connected"),
            hindsight_error=hs_err,
            hindsight_memories_json=recall_res.get("results", []),
            hindsight_reflection=reflect_res.get("reflection", ""),
            rag_runbooks_json=rag_runbooks,
            suspected_root_causes_json=data.get("suspected_root_causes", []),
            confirmed_root_cause=str(data.get("confirmed_root_cause") or ""),
            hypotheses_json=data.get("hypotheses", []),
            recommendations_json=data.get("recommendations", []),
            supporting_evidence_json=data.get("supporting_evidence", []),
            error_detail=(
                f"Investigated without historical Hindsight context: {hs_err}"
                if hs_err and not recall_res.get("ok")
                else ""
            ),
            is_simulation=is_sim,
        )
        db.add(inv)

        # Queue consequential recommendations for human approval
        for rec in (data.get("recommendations") or [])[:4]:
            rb_code = rec.get("runbook_code")
            rb_obj = db.query(Runbook).filter(Runbook.workspace_id == workspace_id, Runbook.code == rb_code).first() if rb_code else None
            db.add(
                ApprovalRequest(
                    workspace_id=workspace_id,
                    incident_id=incident.id,
                    action_type="apply_remediation",
                    title=str(rec.get("title") or "Apply recommended step"),
                    description=str(rec.get("description") or ""),
                    runbook_id=rb_obj.id if rb_obj else None,
                    status="pending",
                    requested_by="RecallOps AI SRE",
                )
            )

        db.add(
            IncidentEvent(
                workspace_id=workspace_id,
                incident_id=incident.id,
                event_type="investigation_completed",
                actor_name=f"Groq ({groq_res['model']})",
                title="AI investigation completed",
                detail=f"Hindsight bank '{bank_id}' ({recall_res.get('status')}); {len(recall_res.get('results', []))} historical memories retrieved.",
            )
        )
        db.commit()
        db.refresh(inv)
        ws_manager.broadcast_sync(f"incident:{incident.id}", {"type": "investigation_completed", "incident_id": incident.id})
        return inv

    def verify_service_recovery(self, db: Session, workspace_id: int, incident: Incident) -> dict[str, Any]:
        svc = db.query(Service).filter(Service.id == incident.service_id).first() if incident.service_id else None
        if not svc or not svc.health_endpoint:
            incident.recovery_verified = False
            incident.recovery_verification_detail = "No health endpoint configured on service; manual verification required."
            db.commit()
            return {"verified": False, "detail": incident.recovery_verification_detail}

        try:
            with httpx.Client(timeout=5.0) as hc:
                t0 = datetime.now(timezone.utc)
                resp = hc.get(svc.health_endpoint)
                ms = round((datetime.now(timezone.utc) - t0).total_seconds() * 1000.0, 2)
                ok = 200 <= resp.status_code < 400
                status = "operational" if ok else "degraded"
                svc.current_status = status
                svc.last_checked_at = datetime.now(timezone.utc)
                db.add(
                    HealthCheckResult(
                        workspace_id=workspace_id,
                        service_id=svc.id,
                        status=status,
                        http_status=resp.status_code,
                        latency_ms=ms,
                        detail=f"Recovery probe HTTP {resp.status_code} in {ms}ms",
                    )
                )
                incident.recovery_verified = ok
                incident.recovery_verification_detail = f"Health check {svc.health_endpoint} returned HTTP {resp.status_code} ({ms}ms)."
                db.commit()
                return {"verified": ok, "detail": incident.recovery_verification_detail}
        except Exception as exc:
            incident.recovery_verified = False
            incident.recovery_verification_detail = f"Health check failed ({svc.health_endpoint}): {exc}"
            db.commit()
            return {"verified": False, "detail": incident.recovery_verification_detail}

    def record_resolution_attempt(
        self,
        db: Session,
        workspace_id: int,
        incident: Incident,
        title: str,
        steps_taken: str,
        outcome: str,
        applied_by: str,
        runbook_id: Optional[int] = None,
    ) -> ResolutionAttempt:
        svc = db.query(Service).filter(Service.id == incident.service_id, Service.workspace_id == workspace_id).first() if incident.service_id else None
        direct_app = (
            db.query(Application).filter(Application.id == incident.application_id, Application.workspace_id == workspace_id).first()
            if incident.application_id
            else None
        )
        bank_id, app = hindsight_service.resolve_incident_bank(db, workspace_id, direct_app, svc)
        if app and incident.application_id != app.id:
            incident.application_id = app.id

        rb = db.query(Runbook).filter(Runbook.id == runbook_id, Runbook.workspace_id == workspace_id).first() if runbook_id else None
        if rb:
            if outcome == "succeeded":
                rb.success_count += 1
            elif outcome == "failed":
                rb.failure_count += 1

        verified = False
        if outcome == "succeeded":
            probe = self.verify_service_recovery(db, workspace_id, incident)
            verified = probe["verified"]

        attempt = ResolutionAttempt(
            workspace_id=workspace_id,
            incident_id=incident.id,
            runbook_id=rb.id if rb else None,
            title=title,
            steps_taken=steps_taken,
            outcome=outcome,
            verified_outcome=verified,
            applied_by=applied_by,
            hindsight_retained=False,
            is_simulation=bool(incident.is_simulation),
        )
        db.add(attempt)
        db.flush()

        mem_content = (
            f"Incident {incident.incident_key} ({incident.severity}) — {incident.title} | "
            f"Application: {app.name.strip() if app else 'Unassigned'} | "
            f"Service: {svc.name if svc else 'unknown'} ({incident.environment}) | "
            f"Error: {incident.error_message or incident.title} | Attempt: {title} | Steps: {steps_taken} | "
            f"Runbook: {f'{rb.code} v{rb.version or 1.0}' if rb else 'none'} | Outcome: {outcome} | Applied by: {applied_by} | "
            f"Verification: {'verified via health probe' if verified else 'developer-reported (unverified)'}."
        )
        ret = hindsight_service.retain(
            db=db,
            workspace_id=workspace_id,
            bank_id=bank_id,
            content=mem_content,
            context="resolution_attempt",
            tags=[outcome, svc.slug if svc else "general", rb.code if rb else "no-runbook"],
            application_id=app.id if app else None,
            service_id=svc.id if svc else None,
            incident_id=incident.id,
            verified_outcome=verified,
            outcome_label=outcome,
            document_id=f"ws-{workspace_id}-inc-{incident.id}-attempt-{attempt.id}",
            metadata={
                "incident_key": incident.incident_key,
                "severity": incident.severity,
                "application": app.name.strip() if app else "unassigned",
                "service": svc.slug if svc else "general",
                "outcome": outcome,
                "runbook_code": rb.code if rb else "",
                "runbook_version": rb.version if rb else "",
            },
            app_name=app.name.strip() if app else "",
            environment=incident.environment,
            is_simulation=bool(incident.is_simulation),
        )
        attempt.hindsight_retained = bool(ret.get("ok"))
        attempt.hindsight_memory_id = ret.get("memory_id")

        db.add(
            IncidentEvent(
                workspace_id=workspace_id,
                incident_id=incident.id,
                event_type="resolution_attempt",
                actor_name=applied_by,
                title=f"Resolution attempt ({outcome}): {title}",
                detail=f"Hindsight retain ({bank_id}): {ret.get('status')}",
            )
        )
        db.commit()
        db.refresh(attempt)
        ws_manager.broadcast_sync(f"incident:{incident.id}", {"type": "attempt_recorded", "incident_id": incident.id})
        return attempt

    def retry_attempt_retain(
        self, db: Session, workspace_id: int, incident: Incident, attempt: ResolutionAttempt
    ) -> dict[str, Any]:
        svc = db.query(Service).filter(Service.id == incident.service_id, Service.workspace_id == workspace_id).first() if incident.service_id else None
        direct_app = (
            db.query(Application).filter(Application.id == incident.application_id, Application.workspace_id == workspace_id).first()
            if incident.application_id
            else None
        )
        bank_id, app = hindsight_service.resolve_incident_bank(db, workspace_id, direct_app, svc)
        rb = db.query(Runbook).filter(Runbook.id == attempt.runbook_id).first() if attempt.runbook_id else None
        mem_content = (
            f"Incident {incident.incident_key} ({incident.severity}) — {incident.title} | "
            f"Application: {app.name.strip() if app else 'Unassigned'} | "
            f"Service: {svc.name if svc else 'unknown'} ({incident.environment}) | "
            f"Error: {incident.error_message or incident.title} | Attempt: {attempt.title} | Steps: {attempt.steps_taken} | "
            f"Runbook: {rb.code if rb else 'none'} | Outcome: {attempt.outcome} | Applied by: {attempt.applied_by} | "
            f"Verification: {'verified via health probe' if attempt.verified_outcome else 'developer-reported (unverified)'}."
        )
        ret = hindsight_service.retain(
            db=db,
            workspace_id=workspace_id,
            bank_id=bank_id,
            content=mem_content,
            context="resolution_attempt",
            tags=[attempt.outcome, svc.slug if svc else "general", rb.code if rb else "no-runbook"],
            application_id=app.id if app else None,
            service_id=svc.id if svc else None,
            incident_id=incident.id,
            verified_outcome=attempt.verified_outcome,
            outcome_label=attempt.outcome,
            document_id=f"ws-{workspace_id}-inc-{incident.id}-attempt-{attempt.id}",
            metadata={
                "incident_key": incident.incident_key,
                "severity": incident.severity,
                "application": app.name.strip() if app else "unassigned",
                "service": svc.slug if svc else "general",
                "outcome": attempt.outcome,
                "runbook_code": rb.code if rb else "",
            },
            app_name=app.name.strip() if app else "",
            environment=incident.environment,
            is_simulation=bool(incident.is_simulation),
        )
        attempt.hindsight_retained = bool(ret.get("ok"))
        attempt.hindsight_memory_id = ret.get("memory_id")
        db.commit()
        return ret

    def generate_retrospective_draft(
        self, db: Session, workspace_id: int, incident: Incident, due_days: int = 3
    ) -> tuple[Optional[Retrospective], Optional[str]]:
        svc = db.query(Service).filter(Service.id == incident.service_id, Service.workspace_id == workspace_id).first() if incident.service_id else None
        direct_app = (
            db.query(Application).filter(Application.id == incident.application_id, Application.workspace_id == workspace_id).first()
            if incident.application_id
            else None
        )
        _, app = hindsight_service.resolve_incident_bank(db, workspace_id, direct_app, svc)
        events = db.query(IncidentEvent).filter(IncidentEvent.incident_id == incident.id).order_by(IncidentEvent.created_at.asc()).all()
        attempts = db.query(ResolutionAttempt).filter(ResolutionAttempt.incident_id == incident.id).all()
        rb_ids = [a.runbook_id for a in attempts if a.runbook_id]
        rbs = {r.id: r.code for r in db.query(Runbook).filter(Runbook.id.in_(rb_ids)).all()} if rb_ids else {}
        inv = db.query(Investigation).filter(Investigation.incident_id == incident.id).order_by(Investigation.created_at.desc()).first()
        notes = db.query(DeveloperNote).filter(DeveloperNote.incident_id == incident.id, DeveloperNote.author_role == "developer").all()

        dur_mins = None
        if incident.detected_at and incident.resolved_at:
            d0 = incident.detected_at.replace(tzinfo=timezone.utc) if incident.detected_at.tzinfo is None else incident.detected_at
            d1 = incident.resolved_at.replace(tzinfo=timezone.utc) if incident.resolved_at.tzinfo is None else incident.resolved_at
            dur_mins = max(int((d1 - d0).total_seconds() // 60), 0)

        confirmed_rc = (incident.confirmed_root_cause or (inv.confirmed_root_cause if inv else "") or "").strip()
        bundle = {
            "incident_key": incident.incident_key,
            "title": incident.title,
            "severity": incident.severity,
            "application": app.name.strip() if app else "Unassigned",
            "service": svc.name if svc else "Unmapped",
            "environment": incident.environment,
            "description": incident.description,
            "error_message": redact_sensitive_text(incident.error_message or ""),
            "resolution_summary": incident.resolution_summary,
            "recovery_verified": incident.recovery_verified,
            "resolution_duration_minutes": dur_mins,
            "detected_at": incident.detected_at.isoformat() if incident.detected_at else None,
            "resolved_at": incident.resolved_at.isoformat() if incident.resolved_at else None,
            "confirmed_root_cause": confirmed_rc,
            "suspected_root_causes": inv.suspected_root_causes_json if inv else [],
            "events": [{"time": e.created_at.isoformat(), "actor": e.actor_name, "title": e.title, "detail": e.detail} for e in events],
            "attempts": [{"title": a.title, "steps": a.steps_taken, "outcome": a.outcome, "verified": a.verified_outcome, "runbook_code": rbs.get(a.runbook_id)} for a in attempts],
            "engineer_notes": [{"author": n.author_name, "note": n.content} for n in notes],
        }

        res = groq_service.generate_retrospective(db, workspace_id, bundle)
        if not res["ok"]:
            return None, res["error"]

        data = res["data"]
        from datetime import timedelta
        retro = db.query(Retrospective).filter(Retrospective.incident_id == incident.id).first()
        if not retro:
            retro = Retrospective(
                workspace_id=workspace_id,
                incident_id=incident.id,
                title=f"Retrospective: {incident.incident_key} — {incident.title}",
                due_date=datetime.now(timezone.utc) + timedelta(days=due_days),
            )
            db.add(retro)

        retro.summary = str(data.get("summary") or "")
        retro.business_impact = str(data.get("business_impact") or "")
        retro.technical_impact = str(data.get("technical_impact") or "")
        retro.root_cause = str(data.get("root_cause") or "")
        retro.root_cause_status = "CONFIRMED" if confirmed_rc else "NEEDS_VERIFICATION"
        retro.timeline_summary = str(data.get("timeline_summary") or "")
        retro.successful_steps_json = data.get("successful_steps", [])
        retro.failed_steps_json = data.get("failed_steps", [])
        retro.runbooks_used_json = data.get("runbooks_used", [])
        retro.what_went_well_json = data.get("what_went_well", [])
        retro.what_went_wrong_json = data.get("what_went_wrong", [])
        retro.lessons_learned = str(data.get("lessons_learned") or "")
        retro.preventive_actions_json = data.get("preventive_actions", [])
        retro.is_simulation = bool(incident.is_simulation)

        db.commit()
        db.refresh(retro)
        return retro, None


incident_engine = IncidentEngine()
