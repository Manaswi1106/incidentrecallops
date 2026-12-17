from __future__ import annotations

from typing import Any
from sqlalchemy.orm import Session

from app.models import (
    Application,
    FollowUpTask,
    Incident,
    IncidentEvent,
    Service,
    Workflow,
    WorkflowExecution,
)
from app.services.hindsight_service import hindsight_service
from app.services.notification_service import notification_service


class WorkflowEngine:
    """Executes database-stored automation workflows on real incident & alert triggers."""

    def _matches_conditions(self, conditions: list[dict[str, Any]], ctx: dict[str, Any]) -> bool:
        for cond in conditions or []:
            field = cond.get("field", "")
            op = cond.get("op", "equals")
            expected = str(cond.get("value", "")).lower()
            actual = str(ctx.get(field, "")).lower()
            if op == "equals" and actual != expected:
                return False
            if op == "contains" and expected not in actual:
                return False
        return True

    def execute_trigger(
        self,
        db: Session,
        workspace_id: int,
        trigger_type: str,
        context: dict[str, Any],
        entity_ref: str = "",
    ) -> list[WorkflowExecution]:
        workflows = (
            db.query(Workflow)
            .filter(
                Workflow.workspace_id == workspace_id,
                Workflow.trigger_type == trigger_type,
                Workflow.enabled.is_(True),
            )
            .all()
        )
        executions: list[WorkflowExecution] = []
        for wf in workflows:
            if not self._matches_conditions(wf.conditions_json or [], context):
                ex = WorkflowExecution(
                    workspace_id=workspace_id,
                    workflow_id=wf.id,
                    trigger_event=trigger_type,
                    entity_ref=entity_ref,
                    status="skipped",
                    actions_log_json=[{"reason": "Conditions did not match"}],
                )
                db.add(ex)
                executions.append(ex)
                continue

            actions_log: list[dict[str, Any]] = []
            status = "succeeded"
            err_msg = ""
            try:
                for act in wf.actions_json or []:
                    atype = act.get("type", "")
                    params = act.get("params") or {}

                    if atype == "notify_oncall":
                        ch = params.get("channel", "in_app")
                        if not notification_service.EXTERNAL_CHANNELS_ENABLED and ch != "in_app":
                            ch = "in_app"
                        recip = params.get("recipient", "")
                        notif = notification_service.dispatch(
                            db=db,
                            workspace_id=workspace_id,
                            channel=ch,
                            recipient=recip,
                            subject=f"Workflow '{wf.name}' ({trigger_type})",
                            body=f"Triggered for {entity_ref}: {context.get('title', '')}",
                        )
                        actions_log.append({"action": atype, "delivery_status": notif.delivery_status, "error": notif.error_detail})

                    elif atype == "retrieve_hindsight":
                        inc_id = context.get("incident_id")
                        app_id = context.get("application_id")
                        app = db.query(Application).filter(Application.id == app_id).first() if app_id else None
                        bank_id = hindsight_service.bank_id_for_app(workspace_id, app, str(context.get("service_slug") or "general"))
                        res = hindsight_service.recall(
                            db=db,
                            workspace_id=workspace_id,
                            bank_id=bank_id,
                            query=f"{context.get('title', '')} {context.get('error_message', '')}",
                            incident_id=inc_id,
                        )
                        actions_log.append({"action": atype, "ok": res["ok"], "hits": len(res.get("results", [])), "error": res.get("error", "")})

                    elif atype == "create_follow_up":
                        task = FollowUpTask(
                            workspace_id=workspace_id,
                            incident_id=context.get("incident_id"),
                            title=params.get("title") or f"Follow-up from {entity_ref}",
                            description=params.get("description") or f"Auto-created by workflow {wf.name}",
                            priority=params.get("priority", "high"),
                            status="open",
                        )
                        db.add(task)
                        actions_log.append({"action": atype, "created_task": task.title})

                    elif atype == "assign_responder" and context.get("incident_id") and params.get("user_id"):
                        inc = db.query(Incident).filter(Incident.id == context["incident_id"]).first()
                        if inc:
                            inc.commander_id = int(params["user_id"])
                            db.add(
                                IncidentEvent(
                                    workspace_id=workspace_id,
                                    incident_id=inc.id,
                                    event_type="assignment",
                                    actor_name=f"Workflow: {wf.name}",
                                    title="Assigned incident commander via workflow",
                                )
                            )
                            actions_log.append({"action": atype, "commander_id": inc.commander_id})
                    else:
                        actions_log.append({"action": atype, "note": "Recorded action step"})
            except Exception as exc:
                status = "failed"
                err_msg = str(exc)

            ex = WorkflowExecution(
                workspace_id=workspace_id,
                workflow_id=wf.id,
                trigger_event=trigger_type,
                entity_ref=entity_ref,
                status=status,
                actions_log_json=actions_log,
                error_message=err_msg,
            )
            db.add(ex)
            executions.append(ex)

        db.commit()
        return executions


workflow_engine = WorkflowEngine()
