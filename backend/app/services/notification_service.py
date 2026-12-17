from __future__ import annotations

import smtplib
from email.message import EmailMessage
from typing import Any, Optional
import httpx
from sqlalchemy.orm import Session

from app.config import get_settings, mask_secret
from app.models import IntegrationConfig, Notification


class NotificationService:
    """
    Dispatches real notifications. External notification channels (Slack, SMTP, Twilio)
    are kept disabled by default for this deployment while preserving existing in-app notifications.
    """

    EXTERNAL_CHANNELS_ENABLED = False

    def _get_cfg(self, db: Session, workspace_id: int, provider: str) -> dict[str, Any]:
        row = (
            db.query(IntegrationConfig)
            .filter(IntegrationConfig.workspace_id == workspace_id, IntegrationConfig.provider == provider)
            .first()
        )
        return dict(row.config_json or {}) if row else {}

    def _resolve_slack_cfg(self, db: Session, workspace_id: int) -> dict[str, str]:
        settings = get_settings()
        cfg = self._get_cfg(db, workspace_id, "slack")
        env_hook = (settings.slack_webhook_url or "").strip()
        db_hook = str(cfg.get("webhook_url") or "").strip()
        webhook = env_hook or db_hook
        if env_hook:
            source = "backend/.env"
        elif db_hook:
            source = "workspace_db"
        else:
            source = "not_configured"
        return {"webhook_url": webhook, "source": source}

    def get_slack_status(self, db: Session, workspace_id: int) -> dict[str, Any]:
        c = self._resolve_slack_cfg(db, workspace_id)
        webhook = c["webhook_url"]
        if not webhook:
            return {
                "provider": "slack",
                "connected": False,
                "status": "not_connected",
                "source": c["source"],
                "webhook_url_masked": "",
                "error": "SLACK_WEBHOOK_URL is not configured in backend/.env.",
            }
        if not (webhook.startswith("https://") or webhook.startswith("http://")):
            return {
                "provider": "slack",
                "connected": False,
                "status": "error",
                "source": c["source"],
                "webhook_url_masked": mask_secret(webhook),
                "error": "Configured Slack webhook URL is not a valid http(s) URL.",
            }
        return {
            "provider": "slack",
            "connected": True,
            "status": "connected",
            "source": c["source"],
            "webhook_url_masked": mask_secret(webhook),
            "error": "",
        }

    def dispatch(
        self,
        db: Session,
        workspace_id: int,
        channel: str,
        recipient: str,
        subject: str,
        body: str,
        user_id: Optional[int] = None,
    ) -> Notification:
        settings = get_settings()
        delivery_status = "failed_not_configured"
        error_detail = ""

        if channel == "in_app":
            delivery_status = "delivered"

        elif not self.EXTERNAL_CHANNELS_ENABLED and channel in {"slack", "email", "call"}:
            delivery_status = "disabled"
            error_detail = f"External notification integration '{channel}' is disabled for this deployment."

        elif channel == "slack":
            webhook = self._resolve_slack_cfg(db, workspace_id)["webhook_url"]
            if not webhook:
                delivery_status = "failed_not_configured"
                error_detail = "SLACK_WEBHOOK_URL is not configured in backend/.env."
            else:
                try:
                    with httpx.Client(timeout=5.0) as hc:
                        r = hc.post(webhook, json={"text": f"*{subject}*\n{body}"})
                        r.raise_for_status()
                    delivery_status = "delivered"
                except Exception as exc:
                    delivery_status = "failed_error"
                    error_detail = f"Slack delivery failed: {exc}"

        elif channel == "email":
            cfg = self._get_cfg(db, workspace_id, "smtp")
            host = (settings.smtp_host or "").strip() or str(cfg.get("host") or "").strip()
            port = int(settings.smtp_port or cfg.get("port") or 587)
            user = (settings.smtp_user or "").strip() or str(cfg.get("user") or "").strip()
            pwd = (settings.smtp_password or "").strip() or str(cfg.get("password") or "").strip()
            sender = (settings.smtp_from_email or "").strip() or str(cfg.get("from_email") or "").strip() or user
            if not host or not sender or not recipient:
                delivery_status = "failed_not_configured"
                error_detail = "SMTP host/sender or recipient email is not configured."
            else:
                try:
                    msg = EmailMessage()
                    msg["Subject"] = subject
                    msg["From"] = sender
                    msg["To"] = recipient
                    msg.set_content(body)
                    with smtplib.SMTP(host, port, timeout=6) as srv:
                        srv.starttls()
                        if user and pwd:
                            srv.login(user, pwd)
                        srv.send_message(msg)
                    delivery_status = "delivered"
                except Exception as exc:
                    delivery_status = "failed_error"
                    error_detail = f"SMTP delivery failed: {exc}"

        elif channel == "call":
            cfg = self._get_cfg(db, workspace_id, "twilio")
            sid = (settings.twilio_account_sid or "").strip() or str(cfg.get("account_sid") or "").strip()
            tok = (settings.twilio_auth_token or "").strip() or str(cfg.get("auth_token") or "").strip()
            from_num = (settings.twilio_from_number or "").strip() or str(cfg.get("from_number") or "").strip()
            if not sid or not tok or not from_num or not recipient:
                delivery_status = "failed_not_configured"
                error_detail = "Twilio Live Call Routing is not configured (account_sid, auth_token, from_number)."
            else:
                try:
                    with httpx.Client(timeout=6.0) as hc:
                        r = hc.post(
                            f"https://api.twilio.com/2010-04-01/Accounts/{sid}/Calls.json",
                            auth=(sid, tok),
                            data={
                                "To": recipient,
                                "From": from_num,
                                "Twiml": f"<Response><Say>RecallOps AI Page: {subject}</Say></Response>",
                            },
                        )
                        r.raise_for_status()
                    delivery_status = "delivered"
                except Exception as exc:
                    delivery_status = "failed_error"
                    error_detail = f"Twilio call failed: {exc}"
        else:
            delivery_status = "failed_not_configured"
            error_detail = f"Channel '{channel}' has no configured external provider."

        notif = Notification(
            workspace_id=workspace_id,
            user_id=user_id,
            channel=channel,
            recipient=recipient,
            subject=subject,
            body=body,
            delivery_status=delivery_status,
            error_detail=error_detail,
        )
        db.add(notif)
        db.commit()
        db.refresh(notif)
        return notif


notification_service = NotificationService()
