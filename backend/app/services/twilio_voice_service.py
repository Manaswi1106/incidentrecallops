from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from sqlalchemy.orm import Session
from twilio.base.exceptions import TwilioRestException
from twilio.request_validator import RequestValidator
from twilio.rest import Client as TwilioClient
from twilio.twiml.voice_response import Gather, VoiceResponse

from app.config import get_settings, mask_secret
from app.models import (
    Alert,
    Application,
    CallRecord,
    EscalationJob,
    Incident,
    IncidentEvent,
    Service,
    User,
)
from app.services.hindsight_service import hindsight_service
from app.ws_manager import ws_manager

EMERGENCY_NUMBERS = {"911", "112", "999", "100", "101", "102", "108", "000", "110", "119"}
TERMINAL_CALL_STATUSES = {"completed", "busy", "no-answer", "failed", "canceled"}


def validate_phone_e164(phone: str) -> tuple[str, Optional[str]]:
    cleaned = re.sub(r"[\s\-()]", "", (phone or "").strip())
    if not cleaned:
        return "", "Responder has no mobile phone number configured."
    digits = re.sub(r"\D", "", cleaned)
    if digits in EMERGENCY_NUMBERS or (digits.endswith("911") and len(digits) <= 4):
        return "", "Emergency telephone numbers cannot be dialed automatically."
    if not re.match(r"^\+[1-9]\d{6,14}$", cleaned):
        return "", "Responder phone number must be in international E.164 format (e.g., +14155551234)."
    return cleaned, None


class TwilioVoiceService:
    """Real Twilio Voice integration for on-call paging, TwiML acknowledgement, and escalation callbacks."""

    def _resolve_credentials(self) -> dict[str, str]:
        s = get_settings()
        return {
            "account_sid": (s.twilio_account_sid or "").strip(),
            "auth_token": (s.twilio_auth_token or "").strip(),
            "from_number": (s.twilio_from_number or "").strip(),
            "public_backend_url": (s.public_backend_url or "").strip().rstrip("/"),
        }

    def get_status(self, probe: bool = True) -> dict[str, Any]:
        c = self._resolve_credentials()
        sid, tok, from_num, pub_url = c["account_sid"], c["auth_token"], c["from_number"], c["public_backend_url"]
        has_creds = bool(sid and tok and from_num)
        base = {
            "provider": "twilio",
            "source": "backend/.env" if has_creds else "not_configured",
            "account_sid_masked": mask_secret(sid),
            "from_number_masked": mask_secret(from_num),
            "public_backend_url": pub_url or "Not set",
        }
        if not has_creds:
            return {
                **base,
                "connected": False,
                "status": "not_configured",
                "error": "Not Configured: Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER, and PUBLIC_BACKEND_URL in backend/.env.",
            }
        if not probe:
            return {**base, "connected": True, "status": "connected", "error": ""}

        try:
            client = TwilioClient(sid, tok)
            acct = client.api.accounts(sid).fetch()
            status_val = str(getattr(acct, "status", "active"))
            warn = ""
            if not pub_url or "127.0.0.1" in pub_url or "localhost" in pub_url:
                warn = "Credentials valid, but PUBLIC_BACKEND_URL must be an HTTPS public tunnel URL for live voice callbacks."
            return {
                **base,
                "connected": status_val == "active",
                "status": "connected" if status_val == "active" else status_val,
                "error": warn,
            }
        except Exception as exc:
            return {
                **base,
                "connected": False,
                "status": "error",
                "error": f"Twilio API verification failed: {exc}",
            }

    def validate_signature(self, request_url: str, form_params: dict[str, str], signature: Optional[str]) -> bool:
        c = self._resolve_credentials()
        tok = c["auth_token"]
        if not tok:
            return False
        if not signature:
            return False
        validator = RequestValidator(tok)
        if validator.validate(request_url, form_params, signature):
            return True
        # Behind HTTPS tunnel (ngrok/cloudflared), Uvicorn may see http://127.0.0.1:8001 while Twilio signed PUBLIC_BACKEND_URL
        pub = c["public_backend_url"]
        if pub:
            from urllib.parse import urlsplit
            parts = urlsplit(request_url)
            reconstructed = f"{pub}{parts.path}" + (f"?{parts.query}" if parts.query else "")
            if validator.validate(reconstructed, form_params, signature):
                return True
        return False

    def build_voice_twiml(
        self,
        db: Session,
        call_record_id: int,
    ) -> str:
        c = self._resolve_credentials()
        pub = c["public_backend_url"]
        rec = db.query(CallRecord).filter(CallRecord.id == call_record_id).first()
        inc = db.query(Incident).filter(Incident.id == rec.incident_id).first() if (rec and rec.incident_id) else None
        alr = db.query(Alert).filter(Alert.id == rec.alert_id).first() if (rec and rec.alert_id) else None
        svc = db.query(Service).filter(Service.id == inc.service_id).first() if (inc and inc.service_id) else None

        resp = VoiceResponse()
        if inc:
            svc_label = svc.name if svc else "unmapped service"
            msg = (
                f"RecallOps A I critical alert. {inc.severity} incident {inc.incident_key}. "
                f"Affected service {svc_label}. {inc.title[:160]}."
            )
        elif alr:
            msg = f"RecallOps A I alert {alr.alert_key}. Urgency {alr.urgency}. {alr.title[:160]}."
        else:
            msg = "RecallOps A I incident notification."

        gather_url = f"{pub}/api/twilio/gather?call_record_id={call_record_id}" if pub else f"/api/twilio/gather?call_record_id={call_record_id}"
        gather = Gather(num_digits=1, action=gather_url, method="POST", timeout=12)
        gather.say(f"{msg} Press 1 to acknowledge this incident.", voice="alice")
        resp.append(gather)
        resp.say("No acknowledgement received. Goodbye.", voice="alice")
        return str(resp)

    def initiate_call(
        self,
        db: Session,
        workspace_id: int,
        responder: User,
        incident: Optional[Incident] = None,
        alert: Optional[Alert] = None,
        escalation_job: Optional[EscalationJob] = None,
        reason: str = "On-call responder page",
    ) -> dict[str, Any]:
        c = self._resolve_credentials()
        if not (c["account_sid"] and c["auth_token"] and c["from_number"]):
            return {"ok": False, "status": "not_configured", "error": "Twilio Voice is Not Configured in backend/.env."}
        if not c["public_backend_url"] or "127.0.0.1" in c["public_backend_url"] or "localhost" in c["public_backend_url"]:
            return {
                "ok": False,
                "status": "configuration_required",
                "error": "PUBLIC_BACKEND_URL must be an externally reachable HTTPS URL (tunnel) for Twilio voice & status callbacks.",
            }

        if not responder.phone_consent:
            return {"ok": False, "status": "consent_required", "error": f"Responder '{responder.name}' has not granted phone call consent."}
        if not responder.phone_notifications_enabled:
            return {"ok": False, "status": "disabled_by_user", "error": f"Responder '{responder.name}' has phone notifications disabled."}
        if (responder.availability_status or "available") == "offline":
            return {"ok": False, "status": "responder_offline", "error": f"Responder '{responder.name}' is marked offline."}

        to_number, phone_err = validate_phone_e164(responder.mobile_number)
        if phone_err:
            return {"ok": False, "status": "invalid_phone", "error": phone_err}

        # Duplicate-call prevention / cooldown window (45s) & active in-flight guard
        if incident:
            cutoff = datetime.now(timezone.utc) - timedelta(seconds=45)
            recent = (
                db.query(CallRecord)
                .filter(
                    CallRecord.workspace_id == workspace_id,
                    CallRecord.incident_id == incident.id,
                    CallRecord.responder_id == responder.id,
                    CallRecord.initiated_at >= cutoff,
                )
                .first()
            )
            if recent:
                return {
                    "ok": False,
                    "status": "rate_limited",
                    "error": "A call to this responder for this incident was initiated less than 45 seconds ago.",
                    "call_record_id": recent.id,
                }

        rec = CallRecord(
            workspace_id=workspace_id,
            incident_id=incident.id if incident else None,
            alert_id=alert.id if alert else None,
            responder_id=responder.id,
            escalation_job_id=escalation_job.id if escalation_job else None,
            to_number_masked=mask_secret(to_number),
            call_status="queued",
            escalation_reason=reason,
        )
        db.add(rec)
        db.flush()

        pub = c["public_backend_url"]
        try:
            client = TwilioClient(c["account_sid"], c["auth_token"])
            tw_call = client.calls.create(
                to=to_number,
                from_=c["from_number"],
                url=f"{pub}/api/twilio/voice?call_record_id={rec.id}",
                status_callback=f"{pub}/api/twilio/status?call_record_id={rec.id}",
                status_callback_event=["initiated", "ringing", "answered", "completed"],
                status_callback_method="POST",
                timeout=25,
            )
            rec.twilio_call_sid = tw_call.sid
            rec.call_status = str(getattr(tw_call, "status", "queued") or "queued")
            if incident:
                db.add(
                    IncidentEvent(
                        workspace_id=workspace_id,
                        incident_id=incident.id,
                        event_type="call_initiated",
                        actor_name="Twilio Voice",
                        title=f"Voice call queued to {responder.name} ({rec.to_number_masked})",
                        detail=f"Reason: {reason} | SID: {rec.twilio_call_sid} | Status: {rec.call_status}",
                    )
                )
            db.commit()
            db.refresh(rec)
            ws_manager.broadcast_sync(f"ws:{workspace_id}", {"type": "call_updated", "call_record_id": rec.id})
            if incident:
                ws_manager.broadcast_sync(f"incident:{incident.id}", {"type": "incident_updated", "incident_id": incident.id})
            return {
                "ok": True,
                "call_record_id": rec.id,
                "twilio_call_sid": rec.twilio_call_sid,
                "call_status": rec.call_status,
            }
        except TwilioRestException as exc:
            rec.call_status = "failed"
            rec.error_detail = f"Twilio error {exc.code}: {exc.msg}"
            rec.completed_at = datetime.now(timezone.utc)
            if incident:
                db.add(
                    IncidentEvent(
                        workspace_id=workspace_id,
                        incident_id=incident.id,
                        event_type="call_failed",
                        actor_name="Twilio Voice",
                        title=f"Voice call to {responder.name} failed",
                        detail=rec.error_detail,
                    )
                )
            db.commit()
            return {"ok": False, "status": "failed", "error": rec.error_detail, "call_record_id": rec.id}
        except Exception as exc:
            rec.call_status = "failed"
            rec.error_detail = str(exc)
            rec.completed_at = datetime.now(timezone.utc)
            db.commit()
            return {"ok": False, "status": "failed", "error": rec.error_detail, "call_record_id": rec.id}

    def handle_gather_ack(self, db: Session, call_record_id: int, digits: str) -> str:
        resp = VoiceResponse()
        rec = db.query(CallRecord).filter(CallRecord.id == call_record_id).first()
        if not rec:
            resp.say("Call record not found. Goodbye.", voice="alice")
            return str(resp)

        if digits.strip() != "1":
            resp.say("Invalid selection. Incident was not acknowledged. Goodbye.", voice="alice")
            return str(resp)

        now = datetime.now(timezone.utc)
        if not rec.acknowledged:
            rec.acknowledged = True
            rec.acknowledged_at = now
            responder = db.query(User).filter(User.id == rec.responder_id).first() if rec.responder_id else None
            if rec.incident_id:
                inc = db.query(Incident).filter(Incident.id == rec.incident_id).first()
                if inc:
                    if not inc.acknowledged_at:
                        inc.acknowledged_at = now
                    if not inc.commander_id and rec.responder_id:
                        inc.commander_id = rec.responder_id
                    db.add(
                        IncidentEvent(
                            workspace_id=rec.workspace_id,
                            incident_id=inc.id,
                            event_type="acknowledged_by_phone",
                            actor_name=responder.name if responder else "On-Call Responder",
                            title=f"Incident acknowledged via Twilio Voice (SID {rec.twilio_call_sid or rec.id})",
                            detail="Responder pressed 1 to acknowledge; active escalation halted.",
                        )
                    )
                    # Stop any active escalation jobs on this incident
                    active_jobs = (
                        db.query(EscalationJob)
                        .filter(EscalationJob.incident_id == inc.id, EscalationJob.status == "active")
                        .all()
                    )
                    for job in active_jobs:
                        job.status = "acknowledged"

                    # Retain anonymized escalation effectiveness outcome in Hindsight (no PII/phone numbers)
                    svc = db.query(Service).filter(Service.id == inc.service_id).first() if inc.service_id else None
                    direct_app = db.query(Application).filter(Application.id == inc.application_id).first() if inc.application_id else None
                    bank_id, app = hindsight_service.resolve_incident_bank(db, rec.workspace_id, direct_app, svc)
                    delay_secs = None
                    if inc.detected_at and rec.acknowledged_at:
                        d0 = inc.detected_at.replace(tzinfo=timezone.utc) if inc.detected_at.tzinfo is None else inc.detected_at
                        delay_secs = max(int((now - d0).total_seconds()), 0)
                    hindsight_service.retain(
                        db=db,
                        workspace_id=rec.workspace_id,
                        bank_id=bank_id,
                        content=(
                            f"Escalation outcome for {inc.incident_key} ({inc.severity}): On-call phone page acknowledged via keypress; "
                            f"response_delay_seconds={delay_secs if delay_secs is not None else 'unknown'}; "
                            f"reason={rec.escalation_reason or 'on-call escalation'}. Note: acknowledgement only, not incident resolution."
                        ),
                        context="escalation_acknowledgement",
                        tags=["escalation", "acknowledged", svc.slug if svc else "general"],
                        application_id=app.id if app else None,
                        service_id=svc.id if svc else None,
                        incident_id=inc.id,
                        verified_outcome=True,
                        outcome_label="acknowledged",
                        document_id=f"ws-{rec.workspace_id}-inc-{inc.id}-call-{rec.id}",
                        is_simulation=bool(inc.is_simulation),
                    )
            db.commit()
            ws_manager.broadcast_sync(f"ws:{rec.workspace_id}", {"type": "call_updated", "call_record_id": rec.id})
            if rec.incident_id:
                ws_manager.broadcast_sync(f"incident:{rec.incident_id}", {"type": "incident_updated", "incident_id": rec.incident_id})

        resp.say("Thank you. The incident has been acknowledged and escalation has stopped. Goodbye.", voice="alice")
        return str(resp)

    def handle_status_callback(
        self,
        db: Session,
        call_record_id: int,
        call_sid: str,
        call_status: str,
        duration_seconds: Optional[int],
    ) -> None:
        rec = db.query(CallRecord).filter(CallRecord.id == call_record_id).first()
        if not rec and call_sid:
            rec = db.query(CallRecord).filter(CallRecord.twilio_call_sid == call_sid).first()
        if not rec:
            return

        new_st = call_status.strip().lower()
        # Handle out-of-order callbacks cleanly: never overwrite terminal state with non-terminal
        if rec.call_status in TERMINAL_CALL_STATUSES and new_st not in TERMINAL_CALL_STATUSES:
            return
        if rec.call_status == new_st and rec.call_duration_seconds is not None:
            return

        rec.call_status = new_st
        if duration_seconds is not None:
            rec.call_duration_seconds = duration_seconds
        now = datetime.now(timezone.utc)
        if new_st in TERMINAL_CALL_STATUSES and not rec.completed_at:
            rec.completed_at = now

        if rec.incident_id and new_st in TERMINAL_CALL_STATUSES:
            db.add(
                IncidentEvent(
                    workspace_id=rec.workspace_id,
                    incident_id=rec.incident_id,
                    event_type="call_status",
                    actor_name="Twilio Voice",
                    title=f"Call {rec.twilio_call_sid or rec.id} ended with status: {new_st}",
                    detail=f"Duration: {rec.call_duration_seconds or 0}s | Acknowledged: {rec.acknowledged}",
                )
            )
        # If call went unanswered/failed during an active escalation job, accelerate next step check
        if (
            new_st in {"busy", "no-answer", "failed", "canceled"}
            and not rec.acknowledged
            and rec.escalation_job_id
        ):
            job = db.query(EscalationJob).filter(EscalationJob.id == rec.escalation_job_id, EscalationJob.status == "active").first()
            if job:
                job.next_run_at = now

        db.commit()
        ws_manager.broadcast_sync(f"ws:{rec.workspace_id}", {"type": "call_updated", "call_record_id": rec.id})
        if rec.incident_id:
            ws_manager.broadcast_sync(f"incident:{rec.incident_id}", {"type": "incident_updated", "incident_id": rec.incident_id})


twilio_voice_service = TwilioVoiceService()
