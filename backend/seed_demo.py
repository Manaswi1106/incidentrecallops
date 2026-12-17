"""
OPTIONAL DEMONSTRATION SEED SCRIPT (Explicitly Opt-In)
Run manually only if you want a separate 'RecallOps Demo Environment' workspace populated
with sample catalog services, schedules, and runbooks for local exploration.
Never executed automatically on application startup.

Usage:
  .\.venv\Scripts\python.exe seed_demo.py
"""
from datetime import datetime, timedelta, timezone
from app.auth import hash_password
from app.database import Base, SessionLocal, engine
from app.models import (
    Application,
    Environment,
    EscalationPolicy,
    OnCallSchedule,
    PayRule,
    Runbook,
    Service,
    SeverityDefinition,
    Team,
    User,
    Workflow,
    Workspace,
    WorkspaceMembership,
)


def main() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.query(Workspace).filter(Workspace.slug == "recallops-demo-env").first():
            print("Demo workspace 'recallops-demo-env' already exists.")
            return

        demo_user = db.query(User).filter(User.email == "demo-responder@recallops.local").first()
        if not demo_user:
            demo_user = User(
                email="demo-responder@recallops.local",
                name="Demo SRE Responder",
                password_hash=hash_password("demo-pass-123"),
                timezone="UTC",
            )
            db.add(demo_user)
            db.flush()

        ws = Workspace(name="RecallOps Demo Environment", slug="recallops-demo-env", timezone="UTC")
        db.add(ws)
        db.flush()
        db.add(WorkspaceMembership(user_id=demo_user.id, workspace_id=ws.id, role="admin"))

        for code, label, desc, color, sla in [
            ("SEV0", "Critical Outage", "Full service outage", "#991b1b", 5),
            ("SEV1", "Major Incident", "Severe degradation", "#c62424", 15),
            ("SEV2", "Partial Degradation", "Moderate impact", "#d97706", 30),
            ("SEV3", "Minor Issue", "Low urgency", "#6d55bd", 120),
        ]:
            db.add(SeverityDefinition(workspace_id=ws.id, code=code, label=label, description=desc, color=color, ack_sla_minutes=sla))

        team = Team(workspace_id=ws.id, name="Platform SRE", slug="platform-sre", slack_channel="#platform-incidents")
        db.add(team)
        db.flush()

        db.add(Environment(workspace_id=ws.id, name="production", slug="production", is_production=True))
        db.add(Environment(workspace_id=ws.id, name="staging", slug="staging", is_production=False))

        app_gw = Application(
            workspace_id=ws.id,
            name="Demo Target Service",
            slug="demo-target-service",
            description="Optional local target service for testing real error ingestion.",
            environment="production",
            hindsight_bank_id=f"ws-{ws.id}-app-demo-target-service",
        )
        app_ast = Application(
            workspace_id=ws.id,
            name="Astronomy Shop (OTel Demo)",
            slug="astronomy-shop",
            description="OpenTelemetry Demo microservices application.",
            environment="production",
            repo_url="https://github.com/open-telemetry/opentelemetry-demo",
            hindsight_bank_id=f"ws-{ws.id}-app-astronomy-shop",
        )
        db.add_all([app_gw, app_ast])
        db.flush()

        sched = OnCallSchedule(
            workspace_id=ws.id,
            team_id=team.id,
            name="Platform Primary Rotation",
            timezone="UTC",
            rotation_type="weekly",
            rotation_interval_hours=168,
            responder_ids_json=[demo_user.id],
            anchor_start=datetime.now(timezone.utc) - timedelta(days=2),
        )
        db.add(sched)
        db.flush()

        db.add(
            EscalationPolicy(
                workspace_id=ws.id,
                team_id=team.id,
                name="Platform Default Policy",
                steps_json=[{"order": 1, "delay_minutes": 5, "target_type": "schedule", "target_id": sched.id, "channels": ["in_app", "slack"]}],
            )
        )
        db.add(
            PayRule(
                workspace_id=ws.id,
                name="Standard On-Call Rate",
                currency="USD",
                weekday_hourly_rate=25.0,
                weekend_hourly_rate=40.0,
                holiday_multiplier=1.5,
            )
        )

        svc = Service(
            workspace_id=ws.id,
            application_id=app_gw.id,
            team_id=team.id,
            schedule_id=sched.id,
            name="demo-target-service",
            slug="demo-target-service",
            description="Local target service emitting real exceptions via demo_target_app.py",
            environment="production",
            health_endpoint="http://127.0.0.1:8090/health",
            monitoring_integration="opentelemetry",
        )
        db.add(svc)
        db.flush()

        db.add(
            Runbook(
                workspace_id=ws.id,
                service_id=svc.id,
                code="RB-DEMO-01",
                title="Reset Demo Service Cache & Health Flag",
                description="Calls POST /recover on demo_target_app.py to clear injected fault state.",
                steps_json=["Inspect /health failure detail", "Restore normal handler mode", "Verify HTTP 200 on /health"],
                tags_json=["demo", "cache", "http-500"],
            )
        )

        db.add(
            Workflow(
                workspace_id=ws.id,
                name="Auto-investigate SEV0/SEV1 incidents",
                trigger_type="incident_created",
                conditions_json=[{"field": "severity", "op": "equals", "value": "SEV1"}],
                actions_json=[{"type": "retrieve_hindsight", "params": {}}, {"type": "notify_oncall", "params": {"channel": "in_app"}}],
                enabled=True,
            )
        )

        db.commit()
        print("Created optional demo workspace 'RecallOps Demo Environment'.")
        print("Demo login: demo-responder@recallops.local / demo-pass-123")
        print(f"Workspace ID for webhook testing: {ws.id}")
    finally:
        db.close()


if __name__ == "__main__":
    main()
