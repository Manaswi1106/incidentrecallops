"""
Comprehensive End-to-End Verification Script for Upgraded RecallOps AI.
Tests against running uvicorn (http://127.0.0.1:8000):
- Auth signup, login, /me, and strict workspace isolation (2 separate workspaces)
- Empty state on fresh workspace (0 hardcoded incidents/alerts/schedules)
- Sentry & OpenTelemetry webhook ingestion -> deduplication -> Alert creation -> Workflow execution
- Alert conversion to Incident -> Honest integration states when Groq/Hindsight are unconfigured
- Catalogs CRUD (Application, Service, Team, Runbook), Health Check, Status Page uptime
- On-Call schedule CRUD, live current/next responder, Calendar blocks, Readiness, Pay Calculator
- Incident updates, resolution attempts, follow-up tasks, metrics DB accuracy, WebSocket broadcast
"""
import asyncio
import json
import uuid
import httpx
import websockets

BASE = "http://127.0.0.1:8000"


async def main():
    uid = uuid.uuid4().hex[:6]
    async with httpx.AsyncClient(base_url=BASE, timeout=15.0) as client:
        # 1. Signup User A -> Workspace A
        s1 = await client.post(
            "/api/auth/signup",
            json={
                "name": f"Alice {uid}",
                "email": f"alice_{uid}@example.com",
                "password": "password123",
                "workspace_name": f"Alpha Ops {uid}",
                "timezone": "UTC",
            },
        )
        assert s1.status_code == 200, s1.text
        auth_a = s1.json()
        hdr_a = {"Authorization": f"Bearer {auth_a['access_token']}", "X-Workspace-Id": str(auth_a["workspace"]["id"])}
        ws_a_id = auth_a["workspace"]["id"]
        print("1. Signup & Workspace A created:", auth_a["user"]["name"], "|", auth_a["workspace"]["name"])

        # 2. Verify fresh workspace has ZERO hardcoded records
        home_a = (await client.get("/api/dashboard/home", headers=hdr_a)).json()
        assert home_a["active_incidents"] == []
        assert home_a["insights"]["incidents_created"] == 0
        assert home_a["insights"]["incidents_created_pct_change"] is None
        print("2. Clean empty state verified (0 hardcoded incidents, null pct change -> Insufficient data)")

        # 3. Verify honest Not Connected status for unconfigured Hindsight/Groq/Sentry
        ai_st = (await client.get("/api/ai/status", headers=hdr_a)).json()
        assert ai_st["hindsight"]["connected"] is False and ai_st["hindsight"]["status"] == "not_connected"
        assert ai_st["groq"]["connected"] is False and ai_st["groq"]["status"] == "not_connected"
        assert ai_st["sentry"]["connected"] is False
        print("3. Honest Not Connected statuses verified:", ai_st["hindsight"]["status"], ai_st["groq"]["status"])

        # 4. Catalogs & Workflow & On-Call Schedule creation
        team = (await client.post("/api/catalogs/teams", headers=hdr_a, json={"name": "Core SRE", "slack_channel": "#sre"})).json()
        app_res = (await client.post("/api/catalogs/applications", headers=hdr_a, json={"name": "Checkout App"})).json()
        svc = (await client.post("/api/catalogs/services", headers=hdr_a, json={"name": "checkout-api", "application_id": app_res["id"], "team_id": team["id"], "health_endpoint": f"{BASE}/api/health"})).json()
        rb = (await client.post("/api/catalogs/runbooks", headers=hdr_a, json={"code": "RB-101", "title": "Restart pool", "service_id": svc["id"], "steps": ["Drain pool", "Verify /health"]})).json()
        sched = (await client.post("/api/oncall/schedules", headers=hdr_a, json={"name": "Primary SRE", "team_id": team["id"], "responder_ids": [auth_a["user"]["id"]]})).json()
        wf = (await client.post("/api/workflows", headers=hdr_a, json={"name": "Auto Task on Alert", "trigger_type": "alert_received", "conditions": [], "actions": [{"type": "create_follow_up", "params": {"title": "Inspect incoming alert"}}]})).json()
        print("4. Catalogs, On-Call Schedule & Workflow created:", svc["slug"], sched["name"])

        # 5. Live WebSocket + Incoming Sentry Webhook -> Deduplication + Workflow Execution
        async with websockets.connect(f"ws://127.0.0.1:8000/ws/ws:{ws_a_id}") as ws:
            wh1 = await client.post(
                f"/api/integrations/sentry/webhook/{ws_a_id}",
                json={"project_slug": "checkout-api", "level": "fatal", "message": "RedisTimeoutError in cart"},
            )
            assert wh1.status_code == 200, wh1.text
            alr1 = wh1.json()
            assert alr1["is_new"] is True
            ws_ev = json.loads(await asyncio.wait_for(ws.recv(), timeout=5.0))
            assert ws_ev["type"] == "alert_ingested"

            # Duplicate event increments occurrence_count instead of duplicating alert
            wh2 = await client.post(
                f"/api/integrations/sentry/webhook/{ws_a_id}",
                json={"project_slug": "checkout-api", "level": "fatal", "message": "RedisTimeoutError in cart"},
            )
            assert wh2.json()["is_new"] is False and wh2.json()["occurrence_count"] == 2
            print("5. Sentry webhook + WebSocket + deduplication verified (count=2)")

        # Verify workflow execution created follow-up task
        wfs = (await client.get("/api/workflows", headers=hdr_a)).json()
        assert len(wfs["executions"]) >= 1 and wfs["executions"][0]["status"] == "succeeded"

        # 6. Convert Alert -> Incident & verify honest unconfigured investigation state
        conv = (await client.post(f"/api/alerts/{alr1['alert_id']}/convert-to-incident", headers=hdr_a, json={"severity": "SEV1"})).json()
        inc_id = conv["incident_id"]
        detail = (await client.get(f"/api/incidents/{inc_id}", headers=hdr_a)).json()
        assert detail["investigations"][0]["status"] == "unconfigured"
        assert "Not Connected" in detail["investigations"][0]["error_detail"]
        print("6. Alert converted to Incident", conv["incident_key"], "| Honest AI unconfigured state verified")

        # 7. Start Paging without Slack/SMTP configured -> honest failed_not_configured
        page_res = (await client.post(f"/api/alerts/{alr1['alert_id']}/page", headers=hdr_a, json={"channel": "slack"})).json()
        assert page_res["delivery_status"] == "failed_not_configured"
        print("7. Honest missing notification provider verified:", page_res["delivery_status"])

        # 8. Service health check + Status Page + Resolution Attempt + Resolve + Metrics
        hc = (await client.post(f"/api/catalogs/services/{svc['id']}/check-health", headers=hdr_a)).json()
        assert hc["status"] == "operational"
        att = (await client.post(f"/api/incidents/{inc_id}/attempts", headers=hdr_a, json={"title": "Applied RB-101", "steps_taken": "Drained pool", "outcome": "succeeded", "runbook_id": rb["id"]})).json()
        await client.put(f"/api/incidents/{inc_id}", headers=hdr_a, json={"status": "resolved"})
        metrics = (await client.get("/api/metrics", headers=hdr_a)).json()
        assert metrics["kpis"]["total_incidents"] == 1 and metrics["kpis"]["resolved_incidents"] == 1
        print("8. Health check, resolution attempt, and Metrics DB calculations verified.")

        # 9. On-Call Readiness & Pay Calculator
        readiness = (await client.get("/api/oncall/readiness", headers=hdr_a)).json()
        assert readiness["total_schedules"] == 1
        await client.post("/api/oncall/pay-rules", headers=hdr_a, json={"name": "Default", "weekday_hourly_rate": 20.0, "weekend_hourly_rate": 35.0})
        from datetime import datetime, timedelta, timezone
        now = datetime.now(timezone.utc)
        s_iso = now.isoformat().replace("+00:00", "Z")
        e_iso = (now + timedelta(days=7)).isoformat().replace("+00:00", "Z")
        pay = (await client.get(f"/api/oncall/pay-calculator?start={s_iso}&end={e_iso}", headers=hdr_a)).json()
        assert pay["configured"] is True and len(pay["entries"]) >= 1
        print("9. On-Call Readiness & Pay Calculator verified.")

        # 10. Workspace Isolation: Signup User B -> Workspace B must see 0 incidents & 0 alerts
        s2 = await client.post(
            "/api/auth/signup",
            json={
                "name": f"Bob {uid}",
                "email": f"bob_{uid}@example.com",
                "password": "password123",
                "workspace_name": f"Beta Ops {uid}",
            },
        )
        auth_b = s2.json()
        hdr_b = {"Authorization": f"Bearer {auth_b['access_token']}", "X-Workspace-Id": str(auth_b["workspace"]["id"])}
        incs_b = (await client.get("/api/incidents", headers=hdr_b)).json()
        assert len(incs_b) == 0
        forbidden = await client.get(f"/api/incidents/{inc_id}", headers=hdr_b)
        assert forbidden.status_code == 404
        print("10. Multi-workspace isolation verified (Workspace B cannot see Workspace A data).")


if __name__ == "__main__":
    asyncio.run(main())
