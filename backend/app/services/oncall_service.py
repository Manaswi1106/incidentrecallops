from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from zoneinfo import ZoneInfo
from sqlalchemy.orm import Session

from app.models import (
    EscalationJob,
    EscalationPolicy,
    Incident,
    IncidentEvent,
    OnCallHoliday,
    OnCallSchedule,
    OnCallShift,
    PayRule,
    SeverityDefinition,
    User,
)
from app.services.notification_service import notification_service
from app.services.twilio_voice_service import twilio_voice_service


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class OnCallService:
    """Computes live active/next responders, shift calendar blocks, readiness, pay, and escalations."""

    def get_current_and_next(
        self, db: Session, schedule: OnCallSchedule, at_time: Optional[datetime] = None
    ) -> dict[str, Any]:
        now = _ensure_utc(at_time or datetime.now(timezone.utc))

        # 1. Check explicit shift/override table first
        override = (
            db.query(OnCallShift)
            .filter(
                OnCallShift.schedule_id == schedule.id,
                OnCallShift.starts_at <= now,
                OnCallShift.ends_at > now,
            )
            .order_by(OnCallShift.is_override.desc(), OnCallShift.starts_at.desc())
            .first()
        )

        responders = list(schedule.responder_ids_json or [])
        users_map = {
            u.id: {"id": u.id, "name": u.name, "email": u.email}
            for u in db.query(User).filter(User.id.in_(responders)).all()
        } if responders else {}

        current_user = None
        next_user = None

        if override:
            u = db.query(User).filter(User.id == override.user_id).first()
            if u:
                current_user = {"id": u.id, "name": u.name, "email": u.email}

        if responders:
            anchor = _ensure_utc(schedule.anchor_start or schedule.created_at or now)
            interval_hrs = max(int(schedule.rotation_interval_hours or 168), 1)
            elapsed_hours = max((now - anchor).total_seconds() / 3600.0, 0.0)
            slot = int(elapsed_hours // interval_hrs)
            if not current_user:
                uid = responders[slot % len(responders)]
                current_user = users_map.get(uid)
            next_uid = responders[(slot + 1) % len(responders)]
            next_user = users_map.get(next_uid)

        return {
            "current_responder": current_user,
            "next_responder": next_user,
            "status": "active" if current_user else "unassigned",
        }

    def generate_calendar_blocks(
        self,
        db: Session,
        workspace_id: int,
        start_dt: datetime,
        end_dt: datetime,
        schedule_id: Optional[int] = None,
    ) -> list[dict[str, Any]]:
        q = db.query(OnCallSchedule).filter(OnCallSchedule.workspace_id == workspace_id)
        if schedule_id:
            q = q.filter(OnCallSchedule.id == schedule_id)
        schedules = q.all()

        all_user_ids: set[int] = set()
        for sc in schedules:
            all_user_ids.update(sc.responder_ids_json or [])
        explicit_shifts = (
            db.query(OnCallShift)
            .filter(
                OnCallShift.workspace_id == workspace_id,
                OnCallShift.ends_at >= start_dt,
                OnCallShift.starts_at <= end_dt,
            )
            .all()
        )
        for sh in explicit_shifts:
            all_user_ids.add(sh.user_id)

        users_map = {
            u.id: u for u in db.query(User).filter(User.id.in_(list(all_user_ids))).all()
        } if all_user_ids else {}

        blocks: list[dict[str, Any]] = []
        s_utc = _ensure_utc(start_dt)
        e_utc = _ensure_utc(end_dt)

        for sc in schedules:
            responders = list(sc.responder_ids_json or [])
            if responders:
                interval = timedelta(hours=max(int(sc.rotation_interval_hours or 168), 1))
                anchor = _ensure_utc(sc.anchor_start or sc.created_at or s_utc)
                # Fast-forward to first block intersecting [s_utc, e_utc]
                if anchor < s_utc:
                    steps = int((s_utc - anchor).total_seconds() // interval.total_seconds())
                else:
                    steps = 0
                cur_start = anchor + interval * steps
                idx = steps
                while cur_start < e_utc:
                    cur_end = cur_start + interval
                    uid = responders[idx % len(responders)]
                    usr = users_map.get(uid)
                    if usr:
                        blocks.append(
                            {
                                "id": f"rot-{sc.id}-{idx}",
                                "schedule_id": sc.id,
                                "schedule_name": sc.name,
                                "user_id": usr.id,
                                "user_name": usr.name,
                                "starts_at": max(cur_start, s_utc).isoformat(),
                                "ends_at": min(cur_end, e_utc).isoformat(),
                                "is_override": False,
                                "timezone": sc.timezone,
                            }
                        )
                    cur_start = cur_end
                    idx += 1

        for sh in explicit_shifts:
            usr = users_map.get(sh.user_id)
            sc_obj = next((s for s in schedules if s.id == sh.schedule_id), None)
            if usr and (not schedule_id or sh.schedule_id == schedule_id):
                blocks.append(
                    {
                        "id": f"shift-{sh.id}",
                        "schedule_id": sh.schedule_id,
                        "schedule_name": sc_obj.name if sc_obj else f"Schedule #{sh.schedule_id}",
                        "user_id": usr.id,
                        "user_name": usr.name,
                        "starts_at": _ensure_utc(sh.starts_at).isoformat(),
                        "ends_at": _ensure_utc(sh.ends_at).isoformat(),
                        "is_override": sh.is_override,
                        "timezone": sc_obj.timezone if sc_obj else "UTC",
                    }
                )

        blocks.sort(key=lambda b: b["starts_at"])
        return blocks

    def compute_readiness_report(self, db: Session, workspace_id: int) -> dict[str, Any]:
        schedules = db.query(OnCallSchedule).filter(OnCallSchedule.workspace_id == workspace_id).all()
        policies = db.query(EscalationPolicy).filter(EscalationPolicy.workspace_id == workspace_id).all()
        attached_sched_ids: set[int] = set()
        for pol in policies:
            for st in (pol.steps_json or []):
                if st.get("target_type") == "schedule" and st.get("target_id"):
                    attached_sched_ids.add(int(st["target_id"]))

        gaps = []
        covered_count = 0
        for sc in schedules:
            info = self.get_current_and_next(db, sc)
            has_policy = sc.id in attached_sched_ids
            has_responder = info["current_responder"] is not None
            if has_responder and has_policy:
                covered_count += 1
            else:
                reasons = []
                if not has_responder:
                    reasons.append("No responders assigned to schedule")
                if not has_policy:
                    reasons.append("Not attached to any escalation policy")
                gaps.append({"schedule_id": sc.id, "schedule_name": sc.name, "issues": reasons})

        coverage_pct = round((covered_count / len(schedules)) * 100, 1) if schedules else 0.0
        return {
            "total_schedules": len(schedules),
            "fully_covered": covered_count,
            "coverage_percentage": coverage_pct,
            "gaps": gaps,
        }

    def compute_pay_report(
        self,
        db: Session,
        workspace_id: int,
        start_dt: datetime,
        end_dt: datetime,
        pay_rule_id: Optional[int] = None,
    ) -> dict[str, Any]:
        rule = None
        if pay_rule_id:
            rule = db.query(PayRule).filter(PayRule.id == pay_rule_id, PayRule.workspace_id == workspace_id).first()
        if not rule:
            rule = db.query(PayRule).filter(PayRule.workspace_id == workspace_id).first()
        if not rule:
            return {"configured": False, "message": "No Pay Rule configured yet.", "entries": []}

        holidays = {
            h.date_str for h in db.query(OnCallHoliday).filter(OnCallHoliday.workspace_id == workspace_id).all()
        }
        blocks = self.generate_calendar_blocks(db, workspace_id, start_dt, end_dt)
        by_user: dict[int, dict[str, Any]] = {}

        for b in blocks:
            bs = datetime.fromisoformat(b["starts_at"])
            be = datetime.fromisoformat(b["ends_at"])
            tz = ZoneInfo(b.get("timezone") or "UTC") if b.get("timezone") else timezone.utc
            cur = bs
            weekday_hrs = 0.0
            weekend_hrs = 0.0
            holiday_hrs = 0.0
            while cur < be:
                nxt = min(cur + timedelta(hours=1), be)
                hrs = (nxt - cur).total_seconds() / 3600.0
                local_cur = cur.astimezone(tz)
                if local_cur.strftime("%Y-%m-%d") in holidays:
                    holiday_hrs += hrs
                elif local_cur.weekday() >= 5:
                    weekend_hrs += hrs
                else:
                    weekday_hrs += hrs
                cur = nxt

            uid = b["user_id"]
            if uid not in by_user:
                by_user[uid] = {
                    "user_id": uid,
                    "user_name": b["user_name"],
                    "weekday_hours": 0.0,
                    "weekend_hours": 0.0,
                    "holiday_hours": 0.0,
                    "total_pay": 0.0,
                }
            entry = by_user[uid]
            entry["weekday_hours"] = round(entry["weekday_hours"] + weekday_hrs, 2)
            entry["weekend_hours"] = round(entry["weekend_hours"] + weekend_hrs, 2)
            entry["holiday_hours"] = round(entry["holiday_hours"] + holiday_hrs, 2)
            pay = (
                weekday_hrs * rule.weekday_hourly_rate
                + weekend_hrs * rule.weekend_hourly_rate
                + holiday_hrs * rule.weekend_hourly_rate * rule.holiday_multiplier
            )
            entry["total_pay"] = round(entry["total_pay"] + pay, 2)

        return {
            "configured": True,
            "currency": rule.currency,
            "rule_name": rule.name,
            "entries": list(by_user.values()),
        }

    def _resolve_step_responder(self, db: Session, step: dict[str, Any]) -> Optional[User]:
        target_user: Optional[User] = None
        if step.get("target_type") == "user" and step.get("target_id"):
            target_user = db.query(User).filter(User.id == int(step["target_id"])).first()
            if target_user and (target_user.availability_status or "available") == "offline":
                target_user = None
        elif step.get("target_type") == "schedule" and step.get("target_id"):
            sc = db.query(OnCallSchedule).filter(OnCallSchedule.id == int(step["target_id"])).first()
            if sc:
                info = self.get_current_and_next(db, sc)
                if info["current_responder"]:
                    u = db.query(User).filter(User.id == info["current_responder"]["id"]).first()
                    if u and (u.availability_status or "available") != "offline":
                        target_user = u
                if target_user is None and info["next_responder"]:
                    u_next = db.query(User).filter(User.id == info["next_responder"]["id"]).first()
                    if u_next and (u_next.availability_status or "available") != "offline":
                        target_user = u_next
        return target_user

    def execute_escalation_step(
        self,
        db: Session,
        workspace_id: int,
        incident: Incident,
        policy: EscalationPolicy,
        step: dict[str, Any],
        job: Optional[EscalationJob] = None,
    ) -> list[dict[str, Any]]:
        results: list[dict[str, Any]] = []
        target_user = self._resolve_step_responder(db, step)
        recip = target_user.email if target_user else ""
        notif = notification_service.dispatch(
            db=db,
            workspace_id=workspace_id,
            channel="in_app",
            recipient=recip,
            subject=f"[{incident.severity}] Escalation {incident.incident_key}: {incident.title}",
            body=f"Incident {incident.incident_key} escalated via policy '{policy.name}' (step {step.get('order', 1)}).",
            user_id=target_user.id if target_user else None,
        )
        results.append(
            {
                "channel": "in_app",
                "recipient": recip or "unassigned",
                "status": notif.delivery_status,
                "error": notif.error_detail,
            }
        )

        # Initiate real Twilio voice call if responder has phone notifications + consent enabled
        if target_user and target_user.phone_notifications_enabled and target_user.phone_consent:
            call_res = twilio_voice_service.initiate_call(
                db=db,
                workspace_id=workspace_id,
                responder=target_user,
                incident=incident,
                escalation_job=job,
                reason=f"Escalation policy '{policy.name}' step {step.get('order', 1)}",
            )
            results.append(
                {
                    "channel": "twilio_voice",
                    "recipient": target_user.name,
                    "status": call_res.get("call_status") or call_res.get("status"),
                    "error": call_res.get("error", ""),
                    "call_sid": call_res.get("twilio_call_sid"),
                }
            )
        return results

    def enqueue_escalation(
        self, db: Session, workspace_id: int, incident: Incident, policy: EscalationPolicy
    ) -> EscalationJob:
        existing = (
            db.query(EscalationJob)
            .filter(
                EscalationJob.workspace_id == workspace_id,
                EscalationJob.incident_id == incident.id,
                EscalationJob.policy_id == policy.id,
                EscalationJob.status == "active",
            )
            .first()
        )
        if existing:
            return existing

        steps = sorted(policy.steps_json or [], key=lambda x: x.get("order", 1))
        now = datetime.now(timezone.utc)
        job = EscalationJob(
            workspace_id=workspace_id,
            incident_id=incident.id,
            policy_id=policy.id,
            current_step_order=1,
            status="active",
            next_run_at=now,
            max_retries=max(len(steps), 1),
        )
        db.add(job)
        db.commit()
        db.refresh(job)
        return job

    def process_due_escalation_jobs(self, db: Session) -> int:
        now = datetime.now(timezone.utc)
        due_jobs = (
            db.query(EscalationJob)
            .filter(EscalationJob.status == "active")
            .all()
        )
        processed = 0
        for job in due_jobs:
            next_at = _ensure_utc(job.next_run_at) if job.next_run_at else now
            if next_at > now:
                continue
            inc = db.query(Incident).filter(Incident.id == job.incident_id).first()
            if not inc:
                job.status = "canceled"
                db.commit()
                continue
            if inc.status == "resolved":
                job.status = "resolved"
                db.commit()
                continue
            if inc.acknowledged_at is not None:
                job.status = "acknowledged"
                db.commit()
                continue

            pol = db.query(EscalationPolicy).filter(EscalationPolicy.id == job.policy_id).first()
            if not pol:
                job.status = "failed"
                job.last_error = "Escalation policy no longer exists."
                db.commit()
                continue

            steps = sorted(pol.steps_json or [], key=lambda x: x.get("order", 1))
            if not steps or job.current_step_order > len(steps) or job.retry_count >= job.max_retries:
                job.status = "completed"
                db.commit()
                continue

            step = steps[job.current_step_order - 1]
            res = self.execute_escalation_step(db, job.workspace_id, inc, pol, step, job=job)
            processed += 1
            job.retry_count += 1
            delay_mins = max(int(step.get("delay_minutes") or 5), 1)
            if job.current_step_order >= len(steps):
                job.status = "completed"
            else:
                job.current_step_order += 1
                job.next_run_at = now + timedelta(minutes=delay_mins)
            db.add(
                IncidentEvent(
                    workspace_id=job.workspace_id,
                    incident_id=inc.id,
                    event_type="escalation_step",
                    actor_name="Escalation Engine",
                    title=f"Executed escalation policy '{pol.name}' step {step.get('order', job.current_step_order)}",
                    detail=f"Dispatched {len(res)} attempt(s).",
                    metadata_json={"results": res},
                )
            )
            db.commit()
        return processed

    def trigger_escalation(
        self, db: Session, workspace_id: int, incident: Incident, policy: EscalationPolicy
    ) -> list[dict[str, Any]]:
        if incident.acknowledged_at is not None or incident.status == "resolved":
            return [{"channel": "in_app", "recipient": "none", "status": "skipped", "error": "Incident already acknowledged or resolved."}]
        job = self.enqueue_escalation(db, workspace_id, incident, policy)
        steps = sorted(policy.steps_json or [], key=lambda x: x.get("order", 1))
        if not steps:
            job.status = "completed"
            db.commit()
            return []
        step = steps[0]
        results = self.execute_escalation_step(db, workspace_id, incident, policy, step, job=job)
        now = datetime.now(timezone.utc)
        delay_mins = max(int(step.get("delay_minutes") or 5), 1)
        if len(steps) <= 1:
            job.status = "completed"
        else:
            job.current_step_order = 2
            job.next_run_at = now + timedelta(minutes=delay_mins)
        job.retry_count += 1
        db.add(
            IncidentEvent(
                workspace_id=workspace_id,
                incident_id=incident.id,
                event_type="escalation",
                actor_name="Escalation Engine",
                title=f"Triggered escalation policy: {policy.name}",
                detail=f"Dispatched {len(results)} notification/call attempt(s).",
                metadata_json={"results": results, "escalation_job_id": job.id},
            )
        )
        db.commit()
        return results


oncall_service = OnCallService()
