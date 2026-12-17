from datetime import datetime, timezone
from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    Float,
    Boolean,
    DateTime,
    ForeignKey,
    JSON,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------- Auth & Multi-Tenant Workspace Models ----------------


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String(255), unique=True, nullable=False, index=True)
    name = Column(String(150), nullable=False)
    password_hash = Column(String(255), nullable=False)
    avatar_color = Column(String(30), default="#6d55bd")
    timezone = Column(String(80), default="UTC")
    notification_prefs = Column(JSON, default=lambda: {"email": True, "slack": True, "audible_critical": True})
    mobile_number = Column(String(40), default="")
    phone_notifications_enabled = Column(Boolean, default=False)
    phone_consent = Column(Boolean, default=False)
    availability_status = Column(String(30), default="available")  # available | busy | offline
    created_at = Column(DateTime(timezone=True), default=utc_now)

    memberships = relationship("WorkspaceMembership", back_populates="user", cascade="all, delete-orphan")


class Workspace(Base):
    __tablename__ = "workspaces"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    slug = Column(String(120), unique=True, nullable=False, index=True)
    timezone = Column(String(80), default="UTC")
    settings_json = Column(
        JSON,
        default=lambda: {
            "retrospective_due_days": 3,
            "require_approval_for_remediation": True,
            "default_ai_auto_investigate": True,
        },
    )
    created_at = Column(DateTime(timezone=True), default=utc_now)

    memberships = relationship("WorkspaceMembership", back_populates="workspace", cascade="all, delete-orphan")


class WorkspaceMembership(Base):
    __tablename__ = "workspace_memberships"
    __table_args__ = (UniqueConstraint("user_id", "workspace_id", name="uq_user_workspace"),)

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(30), default="admin", nullable=False)  # admin | responder | viewer
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="memberships")
    workspace = relationship("Workspace", back_populates="memberships")


# ---------------- Catalogs: Teams, Apps, Services, Environments, Runbooks ----------------


class Team(Base):
    __tablename__ = "teams"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    slug = Column(String(120), nullable=False, index=True)
    slack_channel = Column(String(120), nullable=True)
    description = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Environment(Base):
    __tablename__ = "environments"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    slug = Column(String(80), nullable=False)
    is_production = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Application(Base):
    __tablename__ = "applications"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    slug = Column(String(120), nullable=False, index=True)
    description = Column(Text, default="")
    environment = Column(String(80), default="production")
    repo_url = Column(String(255), default="")
    hindsight_bank_id = Column(String(150), nullable=False, index=True)
    hindsight_provision_status = Column(String(40), default="not_provisioned")  # provisioned | not_provisioned | failed
    hindsight_provision_error = Column(Text, default="")
    hindsight_provisioned_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Service(Base):
    __tablename__ = "services"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("applications.id", ondelete="SET NULL"), nullable=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    schedule_id = Column(Integer, ForeignKey("oncall_schedules.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(150), nullable=False)
    slug = Column(String(120), nullable=False, index=True)
    description = Column(Text, default="")
    environment = Column(String(80), default="production")
    health_endpoint = Column(String(255), default="")
    monitoring_integration = Column(String(80), default="")
    dependencies_json = Column(JSON, default=list)  # list of service slugs
    current_status = Column(String(40), default="unknown")  # operational | degraded | partial_outage | major_outage | maintenance | unknown
    last_checked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Runbook(Base):
    __tablename__ = "runbooks"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    application_id = Column(Integer, ForeignKey("applications.id", ondelete="SET NULL"), nullable=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    code = Column(String(60), nullable=False, index=True)
    version = Column(String(30), default="1.0")
    title = Column(String(200), nullable=False)
    description = Column(Text, default="")
    prerequisites_json = Column(JSON, default=list)
    troubleshooting_steps_json = Column(JSON, default=list)
    steps_json = Column(JSON, default=list)  # resolution steps
    verification_steps_json = Column(JSON, default=list)
    rollback_steps_json = Column(JSON, default=list)
    tags_json = Column(JSON, default=list)
    success_count = Column(Integer, default=0)
    failure_count = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ---------------- Integrations ----------------


class IntegrationConfig(Base):
    __tablename__ = "integration_configs"
    __table_args__ = (UniqueConstraint("workspace_id", "provider", name="uq_workspace_provider"),)

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    provider = Column(String(60), nullable=False)  # hindsight | groq | sentry | otel | slack | smtp | twilio
    enabled = Column(Boolean, default=False)
    config_json = Column(JSON, default=dict)
    status = Column(String(40), default="not_connected")  # connected | error | not_connected
    last_error = Column(Text, nullable=True)
    last_checked_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


# ---------------- Alerts, Sources, Routes, Heartbeats, Urgency, Grouping ----------------


class AlertSource(Base):
    __tablename__ = "alert_sources"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    source_type = Column(String(60), nullable=False)  # sentry | otel | webhook | heartbeat
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    webhook_secret = Column(String(120), nullable=True)
    enabled = Column(Boolean, default=True)
    last_event_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class AlertUrgencyRule(Base):
    __tablename__ = "alert_urgency_rules"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    match_field = Column(String(60), default="level")  # level | environment | title_contains
    match_value = Column(String(120), nullable=False)
    urgency = Column(String(30), default="high")  # high | medium | low
    enabled = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class AlertGroupingRule(Base):
    __tablename__ = "alert_grouping_rules"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    group_by_service = Column(Boolean, default=True)
    group_by_signature = Column(Boolean, default=True)
    group_by_environment = Column(Boolean, default=True)
    time_window_minutes = Column(Integer, default=15)
    enabled = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class AlertRoute(Base):
    __tablename__ = "alert_routes"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    match_service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    match_urgency = Column(String(30), nullable=True)
    target_team_id = Column(Integer, ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    target_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    escalation_policy_id = Column(Integer, ForeignKey("escalation_policies.id", ondelete="SET NULL"), nullable=True)
    auto_create_incident = Column(Boolean, default=False)
    enabled = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class LiveCallRoute(Base):
    __tablename__ = "live_call_routes"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    phone_number = Column(String(40), default="")
    mode = Column(String(40), default="connect_live")  # connect_live | voicemail
    urgency = Column(String(30), default="high")
    escalation_policy_id = Column(Integer, ForeignKey("escalation_policies.id", ondelete="SET NULL"), nullable=True)
    provider = Column(String(40), default="twilio")
    enabled = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class HeartbeatMonitor(Base):
    __tablename__ = "heartbeat_monitors"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    ping_token = Column(String(80), unique=True, nullable=False, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    interval_seconds = Column(Integer, default=300)
    urgency = Column(String(30), default="high")
    status = Column(String(30), default="waiting")  # active | expired | waiting
    last_ping_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    alert_key = Column(String(40), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    source = Column(String(60), nullable=False)
    source_id = Column(Integer, ForeignKey("alert_sources.id", ondelete="SET NULL"), nullable=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    environment = Column(String(80), default="production")
    urgency = Column(String(30), default="medium")  # high | medium | low
    status = Column(String(40), default="triggered")  # triggered | acknowledged | resolved | escalated | suppressed
    fingerprint = Column(String(160), nullable=False, index=True)
    occurrence_count = Column(Integer, default=1)
    group_leader_id = Column(Integer, ForeignKey("alerts.id", ondelete="SET NULL"), nullable=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True)
    assigned_responder_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    error_message = Column(Text, default="")
    stack_trace = Column(Text, default="")
    raw_payload_json = Column(JSON, default=dict)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ---------------- On-Call: Schedules, Shifts, Holidays, Escalation Policies, Pay Rules ----------------


class OnCallSchedule(Base):
    __tablename__ = "oncall_schedules"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(150), nullable=False)
    timezone = Column(String(80), default="UTC")
    rotation_type = Column(String(40), default="weekly")  # daily | weekly | custom
    rotation_interval_hours = Column(Integer, default=168)
    handoff_hour = Column(Integer, default=9)
    responder_ids_json = Column(JSON, default=list)  # ordered list of user IDs
    anchor_start = Column(DateTime(timezone=True), default=utc_now)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class OnCallShift(Base):
    __tablename__ = "oncall_shifts"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    schedule_id = Column(Integer, ForeignKey("oncall_schedules.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False)
    is_override = Column(Boolean, default=False)
    notes = Column(String(255), default="")
    created_at = Column(DateTime(timezone=True), default=utc_now)


class OnCallHoliday(Base):
    __tablename__ = "oncall_holidays"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    date_str = Column(String(20), nullable=False)  # YYYY-MM-DD
    timezone = Column(String(80), default="UTC")
    created_at = Column(DateTime(timezone=True), default=utc_now)


class EscalationPolicy(Base):
    __tablename__ = "escalation_policies"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, default="")
    # steps: [{"order": 1, "delay_minutes": 5, "target_type": "schedule"|"user", "target_id": 1, "channels": ["slack","email"]}]
    steps_json = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class PayRule(Base):
    __tablename__ = "pay_rules"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    currency = Column(String(10), default="USD")
    weekday_hourly_rate = Column(Float, default=0.0)
    weekend_hourly_rate = Column(Float, default=0.0)
    holiday_multiplier = Column(Float, default=1.5)
    incident_response_bonus = Column(Float, default=0.0)
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ---------------- Incidents, Investigations, Attempts, Notes ----------------


class SeverityDefinition(Base):
    __tablename__ = "severity_definitions"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    code = Column(String(16), nullable=False)  # SEV0, SEV1, SEV2, SEV3
    label = Column(String(60), nullable=False)
    description = Column(Text, default="")
    color = Column(String(30), default="#c62424")
    ack_sla_minutes = Column(Integer, default=15)
    escalation_policy_id = Column(Integer, ForeignKey("escalation_policies.id", ondelete="SET NULL"), nullable=True)


class Incident(Base):
    __tablename__ = "incidents"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_key = Column(String(40), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    severity = Column(String(16), default="SEV2", nullable=False)  # SEV0..SEV3
    status = Column(String(40), default="investigating", nullable=False)  # active | investigating | mitigated | resolved
    source = Column(String(60), default="manual")
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    application_id = Column(Integer, ForeignKey("applications.id", ondelete="SET NULL"), nullable=True)
    team_id = Column(Integer, ForeignKey("teams.id", ondelete="SET NULL"), nullable=True)
    environment = Column(String(80), default="production")
    commander_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    responder_ids_json = Column(JSON, default=list)

    error_message = Column(Text, default="")
    stack_trace = Column(Text, default="")
    metrics_snapshot_json = Column(JSON, default=dict)
    recovery_verified = Column(Boolean, default=False)
    recovery_verification_detail = Column(Text, default="")
    resolution_summary = Column(Text, default="")
    confirmed_root_cause = Column(Text, default="")
    root_cause_verified_by = Column(String(120), default="")
    is_simulation = Column(Boolean, default=False, index=True)

    detected_at = Column(DateTime(timezone=True), default=utc_now)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    mitigated_at = Column(DateTime(timezone=True), nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class IncidentEvent(Base):
    __tablename__ = "incident_events"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True)
    event_type = Column(String(50), nullable=False)
    actor_name = Column(String(120), nullable=False)
    title = Column(String(255), nullable=False)
    detail = Column(Text, default="")
    metadata_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Investigation(Base):
    __tablename__ = "investigations"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(40), default="completed")  # running | completed | error | unconfigured
    provider_model = Column(String(80), default="")
    hindsight_bank_id = Column(String(150), default="")
    hindsight_status = Column(String(40), default="not_connected")
    hindsight_error = Column(Text, default="")
    hindsight_memories_json = Column(JSON, default=list)
    hindsight_reflection = Column(Text, default="")
    rag_runbooks_json = Column(JSON, default=list)
    suspected_root_causes_json = Column(JSON, default=list)
    confirmed_root_cause = Column(Text, default="")
    hypotheses_json = Column(JSON, default=list)
    recommendations_json = Column(JSON, default=list)
    supporting_evidence_json = Column(JSON, default=list)
    error_detail = Column(Text, default="")
    is_simulation = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class ResolutionAttempt(Base):
    __tablename__ = "resolution_attempts"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True)
    runbook_id = Column(Integer, ForeignKey("runbooks.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    steps_taken = Column(Text, default="")
    outcome = Column(String(40), default="pending")  # pending | succeeded | failed | inconclusive
    verified_outcome = Column(Boolean, default=False)
    applied_by = Column(String(120), nullable=False)
    hindsight_retained = Column(Boolean, default=False)
    hindsight_memory_id = Column(String(120), nullable=True)
    is_simulation = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class ApprovalRequest(Base):
    __tablename__ = "approval_requests"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True)
    action_type = Column(String(60), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    runbook_id = Column(Integer, ForeignKey("runbooks.id", ondelete="SET NULL"), nullable=True)
    status = Column(String(30), default="pending")  # pending | approved | rejected | executed
    requested_by = Column(String(120), default="RecallOps AI")
    decided_by = Column(String(120), nullable=True)
    decision_note = Column(Text, default="")
    execution_status = Column(String(30), default="not_executed")  # not_executed | succeeded | failed | inconclusive
    execution_notes = Column(Text, default="")
    executed_by = Column(String(120), nullable=True)
    executed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    decided_at = Column(DateTime(timezone=True), nullable=True)


class DeveloperNote(Base):
    __tablename__ = "developer_notes"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True)
    author_name = Column(String(120), nullable=False)
    author_role = Column(String(30), default="developer")  # developer | agent
    content = Column(Text, nullable=False)
    citations_json = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ---------------- Post-Incident: Retrospectives & Follow-Ups ----------------


class Retrospective(Base):
    __tablename__ = "retrospectives"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), unique=True, nullable=False)
    title = Column(String(255), nullable=False)
    status = Column(String(40), default="draft")  # draft | in_review | completed
    reviewer_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    due_date = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)

    summary = Column(Text, default="")
    business_impact = Column(Text, default="")
    technical_impact = Column(Text, default="")
    root_cause = Column(Text, default="")
    root_cause_status = Column(String(40), default="NEEDS_VERIFICATION")  # NEEDS_VERIFICATION | CONFIRMED
    timeline_summary = Column(Text, default="")
    successful_steps_json = Column(JSON, default=list)
    failed_steps_json = Column(JSON, default=list)
    runbooks_used_json = Column(JSON, default=list)
    what_went_well_json = Column(JSON, default=list)
    what_went_wrong_json = Column(JSON, default=list)
    lessons_learned = Column(Text, default="")
    preventive_actions_json = Column(JSON, default=list)
    hindsight_retained = Column(Boolean, default=False)
    hindsight_memory_id = Column(String(120), nullable=True)
    is_simulation = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class FollowUpTask(Base):
    __tablename__ = "follow_up_tasks"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True)
    retrospective_id = Column(Integer, ForeignKey("retrospectives.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, default="")
    assigned_user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    priority = Column(String(20), default="medium")  # critical | high | medium | low
    status = Column(String(30), default="open")  # open | in_progress | done
    due_date = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ---------------- Status Pages: Health Checks & Maintenance ----------------


class HealthCheckResult(Base):
    __tablename__ = "health_check_results"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(40), nullable=False)  # operational | degraded | partial_outage | major_outage | maintenance | unknown
    http_status = Column(Integer, nullable=True)
    latency_ms = Column(Float, nullable=True)
    detail = Column(Text, default="")
    checked_at = Column(DateTime(timezone=True), default=utc_now)


class MaintenanceAnnouncement(Base):
    __tablename__ = "maintenance_announcements"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(255), nullable=False)
    message = Column(Text, default="")
    starts_at = Column(DateTime(timezone=True), nullable=False)
    ends_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(30), default="scheduled")  # scheduled | in_progress | completed
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ---------------- Workflows, Notifications, Audit Logs, Hindsight References ----------------


class Workflow(Base):
    __tablename__ = "workflows"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(150), nullable=False)
    description = Column(Text, default="")
    trigger_type = Column(String(60), nullable=False)  # alert_received | incident_created | severity_changed | incident_unacknowledged | incident_resolved | retrospective_approved
    conditions_json = Column(JSON, default=list)  # [{"field": "severity", "op": "equals", "value": "SEV0"}]
    actions_json = Column(JSON, default=list)  # [{"type": "start_ai_investigation", "params": {}}]
    enabled = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class WorkflowExecution(Base):
    __tablename__ = "workflow_executions"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    workflow_id = Column(Integer, ForeignKey("workflows.id", ondelete="CASCADE"), nullable=False, index=True)
    trigger_event = Column(String(80), nullable=False)
    entity_ref = Column(String(80), default="")
    status = Column(String(30), nullable=False)  # succeeded | failed | skipped
    actions_log_json = Column(JSON, default=list)
    error_message = Column(Text, default="")
    executed_at = Column(DateTime(timezone=True), default=utc_now)


class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    channel = Column(String(40), nullable=False)  # slack | email | sms | call | in_app
    recipient = Column(String(255), default="")
    subject = Column(String(255), nullable=False)
    body = Column(Text, default="")
    delivery_status = Column(String(40), nullable=False)  # delivered | failed_not_configured | failed_error
    error_detail = Column(Text, default="")
    read = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    actor_email = Column(String(255), default="")
    action = Column(String(120), nullable=False)
    resource_type = Column(String(60), default="")
    resource_id = Column(String(60), default="")
    detail = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utc_now)


class HindsightMemoryRef(Base):
    """
    Stores ONLY reference metadata pointing to real memories inside Vectorize Hindsight.
    Actual memory storage, retrieval, and reflection are performed via the Hindsight API/SDK.
    """

    __tablename__ = "hindsight_memory_refs"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    bank_id = Column(String(150), nullable=False, index=True)
    hindsight_memory_id = Column(String(150), nullable=True)
    operation = Column(String(30), nullable=False)  # retain | recall | reflect
    application_id = Column(Integer, ForeignKey("applications.id", ondelete="SET NULL"), nullable=True)
    service_id = Column(Integer, ForeignKey("services.id", ondelete="SET NULL"), nullable=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="SET NULL"), nullable=True)
    verified_outcome = Column(Boolean, default=False)
    outcome_label = Column(String(60), default="")
    summary_preview = Column(Text, default="")
    status = Column(String(30), default="synced")  # synced | failed
    error_detail = Column(Text, default="")
    is_simulation = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class EscalationJob(Base):
    """Persistent escalation workflow state surviving backend restarts."""

    __tablename__ = "escalation_jobs"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=False, index=True)
    policy_id = Column(Integer, ForeignKey("escalation_policies.id", ondelete="CASCADE"), nullable=False, index=True)
    current_step_order = Column(Integer, default=1)
    status = Column(String(30), default="active", index=True)  # active | acknowledged | resolved | completed | canceled | failed
    next_run_at = Column(DateTime(timezone=True), default=utc_now, index=True)
    retry_count = Column(Integer, default=0)
    max_retries = Column(Integer, default=5)
    last_error = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class CallRecord(Base):
    """Tracks real Twilio Voice call attempts, provider statuses, and keypress acknowledgements."""

    __tablename__ = "call_records"

    id = Column(Integer, primary_key=True, index=True)
    workspace_id = Column(Integer, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    incident_id = Column(Integer, ForeignKey("incidents.id", ondelete="CASCADE"), nullable=True, index=True)
    alert_id = Column(Integer, ForeignKey("alerts.id", ondelete="SET NULL"), nullable=True)
    responder_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    escalation_job_id = Column(Integer, ForeignKey("escalation_jobs.id", ondelete="SET NULL"), nullable=True)
    twilio_call_sid = Column(String(80), nullable=True, index=True)
    to_number_masked = Column(String(40), default="")
    call_status = Column(String(40), default="queued")  # queued | ringing | in-progress | completed | busy | no-answer | failed | canceled
    call_duration_seconds = Column(Integer, nullable=True)
    acknowledged = Column(Boolean, default=False)
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    escalation_reason = Column(Text, default="")
    error_detail = Column(Text, default="")
    initiated_at = Column(DateTime(timezone=True), default=utc_now)
    completed_at = Column(DateTime(timezone=True), nullable=True)
