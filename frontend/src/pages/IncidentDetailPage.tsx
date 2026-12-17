import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  BrainCircuit,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  Send,
  ShieldCheck,
  AlertCircle,
  BookOpen,
  PhoneCall,
} from 'lucide-react';
import { api, wsUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { SeverityBadge, StatusBadge } from '../components/StatusBadge';
import { MarkdownContent } from '../components/MarkdownContent';

interface IncidentDetail {
  id: number;
  incident_key: string;
  title: string;
  description: string;
  severity: string;
  status: string;
  source: string;
  service_name: string | null;
  application_name?: string | null;
  environment: string;
  commander_id: number | null;
  commander_name: string | null;
  error_message: string;
  stack_trace: string;
  recovery_verified: boolean;
  recovery_verification_detail: string;
  resolution_summary: string;
  confirmed_root_cause?: string;
  root_cause_verified_by?: string | null;
  is_simulation?: boolean;
  duration_minutes: number;
  created_at: string;
  timeline: Array<{ id: number; event_type: string; actor_name: string; title: string; detail: string; created_at: string }>;
  related_alerts: Array<{ id: number; alert_key: string; title: string; source: string; urgency: string; status: string; occurrence_count: number; error_message: string; stack_trace: string }>;
  investigations: Array<{
    id: number;
    status: string;
    provider_model: string;
    hindsight_bank_id: string;
    hindsight_status: string;
    hindsight_error?: string;
    hindsight_memories: Array<{
      id: string;
      type: string;
      text: string;
      source_incident_key?: string | null;
      outcome?: string | null;
      verified?: boolean;
      is_simulation?: boolean;
      relevance_score?: number | null;
    }>;
    hindsight_reflection: string;
    rag_runbooks: Array<{
      id: number;
      code: string;
      version?: string;
      title: string;
      effectiveness_pct: number | null;
      total_runs?: number;
      hindsight_warnings?: string[];
    }>;
    suspected_root_causes: string[];
    confirmed_root_cause: string;
    hypotheses: Array<{ hypothesis: string; status: string; evidence: string; historical_reference?: string }>;
    recommendations: Array<{ title: string; description: string; risk_level: string; runbook_code?: string }>;
    supporting_evidence: string[];
    error_detail: string;
    created_at: string;
  }>;
  resolution_attempts: Array<{
    id: number;
    title: string;
    steps_taken: string;
    outcome: string;
    verified_outcome: boolean;
    applied_by: string;
    hindsight_retained: boolean;
    created_at: string;
  }>;
  approvals: Array<{
    id: number;
    title: string;
    description: string;
    runbook_id?: number | null;
    status: string;
    decided_by: string | null;
    execution_status?: string;
    execution_notes?: string;
    executed_by?: string | null;
  }>;
  call_records?: Array<{
    id: number;
    responder_id: number | null;
    responder_name: string;
    twilio_call_sid: string | null;
    to_number_masked: string;
    call_status: string;
    call_duration_seconds: number | null;
    acknowledged: boolean;
    acknowledged_at: string | null;
    escalation_reason: string;
    error_detail: string;
    initiated_at: string;
  }>;
  escalation_jobs?: Array<{
    id: number;
    policy_id: number;
    current_step_order: number;
    status: string;
    next_run_at: string | null;
    last_error: string;
  }>;
  developer_notes: Array<{
    id: number;
    author_name: string;
    author_role: string;
    content: string;
    citations: string[];
    created_at: string;
  }>;
  retrospective: { id: number; status: string; title: string; summary: string; lessons_learned: string; hindsight_retained: boolean } | null;
}

export const IncidentDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { role } = useAuth();
  const [inc, setInc] = useState<IncidentDetail | null>(null);
  const [users, setUsers] = useState<Array<{ id: number; name: string }>>([]);
  const [runbooks, setRunbooks] = useState<Array<{ id: number; code: string; title: string }>>([]);
  const [noteInput, setNoteInput] = useState('');
  const [attemptTitle, setAttemptTitle] = useState('');
  const [attemptSteps, setAttemptSteps] = useState('');
  const [attemptOutcome, setAttemptOutcome] = useState('succeeded');
  const [attemptRb, setAttemptRb] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [rcOpen, setRcOpen] = useState(false);
  const [rcInput, setRcInput] = useState('');
  const [execOutcome, setExecOutcome] = useState<Record<number, string>>({});
  const [execNotes, setExecNotes] = useState<Record<number, string>>({});

  const load = async () => {
    if (!id) return;
    const data = await api.get<IncidentDetail>(`/incidents/${id}`);
    setInc(data);
  };

  useEffect(() => {
    load().catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/users').then(setUsers).catch(() => {});
    api.get<Array<{ id: number; code: string; title: string }>>('/catalogs/runbooks').then(setRunbooks).catch(() => {});
  }, [id]);

  useEffect(() => {
    if (!id) return;
    const ws = new WebSocket(wsUrl(`incident:${id}`));
    ws.onmessage = () => load().catch(() => {});
    return () => ws.close();
  }, [id]);

  if (!inc) return <div className="p-10 text-center text-xs text-gray-500">Loading incident...</div>;

  const latestInv = inc.investigations[0];

  const handleUpdateField = async (body: Record<string, unknown>) => {
    await api.put(`/incidents/${inc.id}`, body);
    await load();
  };

  const handleInvestigate = async () => {
    setBusy('inv');
    setErrorMsg(null);
    try {
      await api.post(`/incidents/${inc.id}/investigate`);
      await load();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Investigation failed');
    } finally {
      setBusy(null);
    }
  };

  const handleAttemptSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attemptTitle.trim()) return;
    setBusy('attempt');
    try {
      await api.post(`/incidents/${inc.id}/attempts`, {
        title: attemptTitle.trim(),
        steps_taken: attemptSteps.trim(),
        outcome: attemptOutcome,
        runbook_id: attemptRb ? Number(attemptRb) : null,
      });
      setAttemptTitle('');
      setAttemptSteps('');
      await load();
    } finally {
      setBusy(null);
    }
  };

  const handleGenerateRetro = async () => {
    setBusy('retro');
    setErrorMsg(null);
    try {
      await api.post(`/incidents/${inc.id}/retrospective/generate`);
      navigate('/post-incident');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Retrospective generation failed');
    } finally {
      setBusy(null);
    }
  };

  const handleCallResponder = async () => {
    setBusy('call');
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await api.post<{ ok: boolean; call_sid?: string; call_status?: string; error?: string; to_number_masked?: string }>(
        `/incidents/${inc.id}/call-responder`,
        {}
      );
      if (res.ok) {
        setNoticeMsg(`Twilio call initiated (${res.call_status || 'queued'}) to ${res.to_number_masked || 'responder'}${res.call_sid ? ` · SID ${res.call_sid}` : ''}`);
      } else {
        setErrorMsg(res.error || 'Failed to initiate Twilio call');
      }
      await load();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : 'Twilio call request failed');
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmRootCause = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rcInput.trim()) return;
    setBusy('rc');
    setErrorMsg(null);
    try {
      await api.post(`/incidents/${inc.id}/confirm-root-cause`, { confirmed_root_cause: rcInput.trim() });
      setRcOpen(false);
      setRcInput('');
      setNoticeMsg('Verified root cause confirmed.');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to confirm root cause');
    } finally {
      setBusy(null);
    }
  };

  const handleRecordExecution = async (apId: number, runbookId?: number | null) => {
    setBusy(`exec-${apId}`);
    setErrorMsg(null);
    try {
      await api.post(`/incidents/${inc.id}/approvals/${apId}/record-execution`, {
        outcome: execOutcome[apId] || 'succeeded',
        execution_notes: execNotes[apId] || '',
        runbook_id: runbookId ?? null,
      });
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record execution');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      {/* Header */}
      <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <div className="flex items-center gap-2">
            <Link to="/incidents" className="inline-flex items-center gap-1 text-[#6d55bd] font-medium hover:underline">
              <ArrowLeft className="h-3.5 w-3.5" /> Incidents
            </Link>
            <span>/</span>
            <span className="font-mono font-semibold text-gray-900">{inc.incident_key}</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 font-mono"><Clock className="h-3.5 w-3.5" /> Duration: {inc.duration_minutes}m</span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={inc.severity} />
              <StatusBadge status={inc.status} />
              {inc.is_simulation && (
                <span className="rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                  SIMULATION
                </span>
              )}
              <span className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] text-gray-600">
                Service: {inc.service_name || 'Unassigned'} · App: {inc.application_name || 'Unassigned'} ({inc.environment})
              </span>
            </div>
            <h1 className="mt-2 text-xl font-semibold text-gray-900">{inc.title}</h1>
            {inc.description && <p className="mt-1 text-xs text-gray-600">{inc.description}</p>}
          </div>

          {role !== 'viewer' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Update severity"
                value={inc.severity}
                onChange={(e) => handleUpdateField({ severity: e.target.value })}
                className="rounded-lg border border-gray-200 px-2.5 py-1.5"
              >
                <option value="SEV0">SEV0</option>
                <option value="SEV1">SEV1</option>
                <option value="SEV2">SEV2</option>
                <option value="SEV3">SEV3</option>
              </select>
              <select
                aria-label="Update status"
                value={inc.status}
                onChange={(e) => handleUpdateField({ status: e.target.value })}
                className="rounded-lg border border-gray-200 px-2.5 py-1.5"
              >
                <option value="active">Active</option>
                <option value="investigating">Investigating</option>
                <option value="mitigated">Mitigated</option>
                <option value="resolved">Resolved</option>
              </select>
              <select
                aria-label="Assign commander"
                value={inc.commander_id || ''}
                onChange={(e) => handleUpdateField({ commander_id: Number(e.target.value) })}
                className="rounded-lg border border-gray-200 px-2.5 py-1.5"
              >
                <option value="">Commander: Unassigned</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <button
                type="button"
                onClick={handleInvestigate}
                disabled={busy === 'inv'}
                className="inline-flex items-center gap-1 rounded-lg bg-[#6d55bd] px-3 py-1.5 font-semibold text-white hover:bg-[#4a3e8a] disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy === 'inv' ? 'animate-spin' : ''}`} /> Run AI Investigation
              </button>
              <button
                type="button"
                onClick={handleCallResponder}
                disabled={busy === 'call'}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-3 py-1.5 font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
              >
                <PhoneCall className="h-3.5 w-3.5 text-[#6d55bd]" /> {busy === 'call' ? 'Calling...' : 'Call Responder'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await api.post(`/incidents/${inc.id}/classify`, { is_simulation: !inc.is_simulation });
                  await load();
                }}
                className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] text-gray-600 hover:bg-gray-50"
              >
                {inc.is_simulation ? 'Mark Production' : 'Mark Simulation'}
              </button>
            </div>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">{errorMsg}</div>
      )}
      {noticeMsg && (
        <div className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] px-4 py-2.5 text-xs text-[#4a3e8a]">{noticeMsg}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_0.9fr]">
        {/* Left Column */}
        <div className="space-y-6">
          {/* Error & Stack Trace + Related Alerts */}
          {(inc.error_message || inc.stack_trace || inc.related_alerts.length > 0) && (
            <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold text-gray-900">Telemetry, Error Details &amp; Related Alerts</h2>
              {inc.error_message && (
                <div className="rounded-lg border border-red-200 bg-red-50/70 p-3 font-mono text-xs text-red-900">{inc.error_message}</div>
              )}
              {inc.stack_trace && (
                <pre className="max-h-44 overflow-auto rounded-lg bg-gray-900 p-3 font-mono text-[11px] text-gray-100">{inc.stack_trace}</pre>
              )}
              {inc.related_alerts.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50 px-3 py-2 text-xs">
                  <span><strong className="font-mono text-[#6d55bd]">{a.alert_key}</strong> · {a.title} ({a.source})</span>
                  <span className="text-gray-500">×{a.occurrence_count}</span>
                </div>
              ))}
            </section>
          )}

          {/* Hindsight + Groq AI Investigation */}
          <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <BrainCircuit className="h-4 w-4 text-[#6d55bd]" /> AI Investigation &amp; Vectorize Hindsight
              </h2>
              {latestInv && (
                <span className="rounded-full bg-[#f7f5ff] px-2.5 py-0.5 text-[11px] font-medium text-[#4a3e8a] border border-[#d9cffa]">
                  Hindsight: {latestInv.hindsight_status} · AI: {latestInv.status}
                </span>
              )}
            </div>

            {!latestInv ? (
              <div className="text-xs text-gray-500">No investigation run yet. Click &ldquo;Run AI Investigation&rdquo; above.</div>
            ) : (
              <div className="space-y-4 text-xs">
                {latestInv.error_detail && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-semibold">Integration Configuration / Execution Notice</div>
                      <p className="mt-0.5">{latestInv.error_detail}</p>
                    </div>
                  </div>
                )}

                {/* Hindsight Historical Memories */}
                <div className="rounded-lg border border-[#d9cffa] bg-[#fbfaff] p-3.5 space-y-2">
                  <div className="font-semibold text-[#4a3e8a]">
                    Historical Experiences Retrieved from Hindsight (Bank: <code className="font-mono">{latestInv.hindsight_bank_id}</code>)
                  </div>
                  {latestInv.hindsight_memories.length === 0 ? (
                    <div className="text-gray-500">
                      {latestInv.hindsight_status === 'connected'
                        ? 'No prior matching memories in this bank yet.'
                        : `Hindsight status: ${latestInv.hindsight_status}${latestInv.hindsight_error ? ` — ${latestInv.hindsight_error}` : '. Configure HINDSIGHT_API_URL in backend/.env to enable cross-incident recall.'}`}
                    </div>
                  ) : (
                    latestInv.hindsight_memories.map((m, i) => (
                      <div key={i} className="rounded border border-gray-200 bg-white p-2.5 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          {m.source_incident_key && (
                            <span className="rounded bg-[#ebe5ff] px-1.5 py-0.5 font-mono font-semibold text-[#4a3e8a]">
                              {m.source_incident_key}
                            </span>
                          )}
                          {m.outcome && (
                            <span className={`rounded px-1.5 py-0.5 font-semibold uppercase ${m.outcome === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : m.outcome === 'failed' ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-700'}`}>
                              {m.outcome}
                            </span>
                          )}
                          <span className={`rounded px-1.5 py-0.5 ${m.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                            {m.verified ? 'Verified' : 'Unverified'}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 ${m.is_simulation ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-600'}`}>
                            {m.is_simulation ? 'Simulation' : 'Production'}
                          </span>
                          {m.relevance_score !== null && m.relevance_score !== undefined && (
                            <span className="rounded bg-gray-50 px-1.5 py-0.5 font-mono text-gray-500">
                              Score: {Number(m.relevance_score).toFixed(3)}
                            </span>
                          )}
                        </div>
                        <div className="text-gray-800 whitespace-pre-wrap">{m.text}</div>
                      </div>
                    ))
                  )}
                  {latestInv.hindsight_reflection && (
                    <div className="rounded border border-[#ebe5ff] bg-white p-3 text-gray-800">
                      <div className="font-semibold text-[#4a3e8a] mb-1">Hindsight Reflection</div>
                      <MarkdownContent content={latestInv.hindsight_reflection} />
                    </div>
                  )}
                </div>

                {/* Confirmed Root Cause (Engineer Verified Only) */}
                {(inc.confirmed_root_cause || latestInv.confirmed_root_cause) ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-900 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong>Confirmed Root Cause:</strong> {inc.confirmed_root_cause || latestInv.confirmed_root_cause}
                      {inc.root_cause_verified_by && <span className="ml-2 text-[11px] text-emerald-700">(Verified by {inc.root_cause_verified_by})</span>}
                    </div>
                  </div>
                ) : (
                  role !== 'viewer' && (
                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-gray-700 font-medium">Root Cause Status: Unconfirmed (historical evidence cannot auto-confirm)</span>
                        <button type="button" onClick={() => setRcOpen((v) => !v)} className="text-[#6d55bd] font-semibold hover:underline">
                          {rcOpen ? 'Cancel' : 'Confirm Verified Root Cause'}
                        </button>
                      </div>
                      {rcOpen && (
                        <form onSubmit={handleConfirmRootCause} className="flex gap-2">
                          <input
                            type="text"
                            required
                            value={rcInput}
                            onChange={(e) => setRcInput(e.target.value)}
                            placeholder="Enter engineer-verified root cause..."
                            className="flex-1 rounded border bg-white px-2.5 py-1.5"
                          />
                          <button type="submit" disabled={busy === 'rc'} className="rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white">
                            Confirm Root Cause
                          </button>
                        </form>
                      )}
                    </div>
                  )
                )}
                {latestInv.suspected_root_causes.length > 0 && (
                  <div>
                    <div className="font-semibold text-gray-700 mb-1">Suspected Root Causes</div>
                    <ul className="list-disc pl-4 space-y-1 text-gray-700">
                      {latestInv.suspected_root_causes.map((s, idx) => <li key={idx}>{s}</li>)}
                    </ul>
                  </div>
                )}
                {latestInv.hypotheses.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-semibold text-gray-700">Hypotheses</div>
                    {latestInv.hypotheses.map((h, idx) => (
                      <div key={idx} className="rounded border border-gray-200 p-2.5 space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-medium">
                          <span>{h.hypothesis}</span>
                          <span className={`rounded px-1.5 py-0.5 uppercase text-[10px] font-semibold ${
                            h.status === 'CONFIRMED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : h.status === 'RULED_OUT'
                                ? 'bg-red-50 text-red-700'
                                : h.status === 'CURRENT_EVIDENCE_SUPPORTED'
                                  ? 'bg-blue-50 text-blue-700'
                                  : h.status === 'HISTORICALLY_SUPPORTED'
                                    ? 'bg-[#ebe5ff] text-[#4a3e8a]'
                                    : 'bg-amber-50 text-amber-800'
                          }`}>
                            {h.status}
                          </span>
                        </div>
                        <p className="text-gray-600"><strong>Current Evidence:</strong> {h.evidence}</p>
                        {h.historical_reference && (
                          <p className="text-[#4a3e8a]"><strong>Historical Reference:</strong> {h.historical_reference}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* RAG Runbooks */}
                {latestInv.rag_runbooks.length > 0 && (
                  <div>
                    <div className="font-semibold text-gray-700 mb-1 flex items-center gap-1"><BookOpen className="h-3.5 w-3.5" /> Relevant Catalog Runbooks (RAG)</div>
                    <div className="space-y-1.5">
                      {latestInv.rag_runbooks.map((rb) => (
                        <div key={rb.id} className="rounded border border-gray-200 px-3 py-2 space-y-1">
                          <div className="flex items-center justify-between">
                            <span>
                              <strong className="font-mono text-[#6d55bd]">{rb.code}</strong>
                              {rb.version ? <span className="ml-1 font-mono text-[10px] text-gray-400">v{rb.version}</span> : null} · {rb.title}
                            </span>
                            <span className="text-gray-500">
                              {rb.effectiveness_pct !== null ? `${rb.effectiveness_pct}% effective (${rb.total_runs ?? 0} runs)` : 'No recorded runs yet'}
                            </span>
                          </div>
                          {rb.hindsight_warnings && rb.hindsight_warnings.length > 0 && (
                            <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-900">
                              <strong>Prior Caution (not excluded):</strong> {rb.hindsight_warnings[0]}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Human Approval Gate */}
          {inc.approvals.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-amber-600" /> Human Approval Queue (Recommended Steps)
              </h2>
              {inc.approvals.map((ap) => (
                <div key={ap.id} className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-gray-900">{ap.title}</div>
                      <div className="text-gray-500">{ap.description}</div>
                    </div>
                    {ap.status === 'pending' && role !== 'viewer' ? (
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => api.post(`/incidents/${inc.id}/approvals/${ap.id}/decide`, { decision: 'approved' }).then(load)} className="rounded bg-[#6d55bd] px-2.5 py-1 font-semibold text-white">Approve Action</button>
                        <button type="button" onClick={() => api.post(`/incidents/${inc.id}/approvals/${ap.id}/decide`, { decision: 'rejected' }).then(load)} className="rounded border px-2.5 py-1">Reject</button>
                      </div>
                    ) : (
                      <span className="rounded-full border bg-white px-2.5 py-0.5 font-medium capitalize">
                        {ap.status} {ap.decided_by ? `by ${ap.decided_by}` : ''} · Execution: {(ap.execution_status || 'not_executed').replace('_', ' ')}
                      </span>
                    )}
                  </div>
                  {ap.status === 'approved' && (!ap.execution_status || ap.execution_status === 'not_executed') && role !== 'viewer' && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-gray-200 pt-2">
                      <select
                        value={execOutcome[ap.id] || 'succeeded'}
                        onChange={(e) => setExecOutcome((prev) => ({ ...prev, [ap.id]: e.target.value }))}
                        className="rounded border bg-white px-2 py-1"
                      >
                        <option value="succeeded">Succeeded</option>
                        <option value="failed">Failed</option>
                        <option value="inconclusive">Inconclusive</option>
                      </select>
                      <input
                        type="text"
                        value={execNotes[ap.id] || ''}
                        onChange={(e) => setExecNotes((prev) => ({ ...prev, [ap.id]: e.target.value }))}
                        placeholder="Actual execution steps & observed outcome..."
                        className="flex-1 min-w-[200px] rounded border bg-white px-2.5 py-1"
                      />
                      <button
                        type="button"
                        disabled={busy === `exec-${ap.id}`}
                        onClick={() => handleRecordExecution(ap.id, ap.runbook_id)}
                        className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                      >
                        Record Execution Outcome
                      </button>
                    </div>
                  )}
                  {ap.execution_notes && (
                    <div className="text-[11px] text-gray-600 border-t border-gray-200 pt-1.5">
                      <strong>Execution Notes ({ap.executed_by || 'Responder'}):</strong> {ap.execution_notes}
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}

          {/* Resolution Attempts & Recovery Verification & Retrospective */}
          <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-gray-900">Resolution Attempts &amp; Recovery Verification</h2>
              <div className="flex gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => api.post(`/incidents/${inc.id}/verify-recovery`).then(load)}
                  className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium hover:bg-gray-50"
                >
                  Verify Service Health
                </button>
                <button
                  type="button"
                  disabled={busy === 'retro'}
                  onClick={handleGenerateRetro}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <FileText className="h-3.5 w-3.5" /> {busy === 'retro' ? 'Drafting...' : 'Draft Retrospective (Groq)'}
                </button>
              </div>
            </div>

            {inc.recovery_verification_detail && (
              <div className={`rounded-lg border p-3 text-xs ${inc.recovery_verified ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-gray-200 bg-gray-50 text-gray-700'}`}>
                {inc.recovery_verification_detail}
              </div>
            )}

            {role !== 'viewer' && (
              <form onSubmit={handleAttemptSubmit} className="rounded-lg border border-gray-200 bg-gray-50 p-3 space-y-2 text-xs">
                <div className="font-semibold text-gray-800">Record Resolution Attempt (Retains to Hindsight)</div>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input type="text" required value={attemptTitle} onChange={(e) => setAttemptTitle(e.target.value)} placeholder="Action taken..." className="rounded border bg-white px-2.5 py-1.5" />
                  <select value={attemptRb} onChange={(e) => setAttemptRb(e.target.value)} className="rounded border bg-white px-2.5 py-1.5">
                    <option value="">No Runbook</option>
                    {runbooks.map((rb) => <option key={rb.id} value={rb.id}>{rb.code}: {rb.title}</option>)}
                  </select>
                  <select value={attemptOutcome} onChange={(e) => setAttemptOutcome(e.target.value)} className="rounded border bg-white px-2.5 py-1.5">
                    <option value="succeeded">Succeeded</option>
                    <option value="failed">Failed</option>
                    <option value="inconclusive">Inconclusive</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input type="text" value={attemptSteps} onChange={(e) => setAttemptSteps(e.target.value)} placeholder="Details / steps executed..." className="flex-1 rounded border bg-white px-2.5 py-1.5" />
                  <button type="submit" disabled={busy === 'attempt'} className="rounded bg-[#6d55bd] px-3.5 py-1.5 font-semibold text-white">Save Attempt</button>
                </div>
              </form>
            )}

            <div className="space-y-2 text-xs">
              {inc.resolution_attempts.map((a) => (
                <div key={a.id} className="flex items-center justify-between rounded-lg border border-gray-200 p-3">
                  <div>
                    <span className={`mr-2 rounded px-1.5 py-0.5 font-semibold ${a.outcome === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{a.outcome}</span>
                    <strong className="text-gray-900">{a.title}</strong>
                    <div className="text-gray-500 mt-0.5">{a.steps_taken} · by {a.applied_by}</div>
                  </div>
                  <span className="text-[11px] text-gray-500">
                    {a.hindsight_retained ? (
                      <span className="text-[#6d55bd] inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3" /> Hindsight retained</span>
                    ) : (
                      role !== 'viewer' ? (
                        <button
                          type="button"
                          onClick={() => api.post(`/incidents/${inc.id}/attempts/${a.id}/retry-retain`).then(load)}
                          className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800 hover:bg-amber-100"
                        >
                          Retry Hindsight Retain
                        </button>
                      ) : 'Not retained'
                    )}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Right Column: Developer Notes (@RecallOps) & Incident Timeline */}
        <div className="space-y-6">
          <section className="rounded-xl border border-gray-200 bg-white p-5 flex flex-col">
            <h2 className="text-sm font-semibold text-gray-900 mb-3">Developer Notes &amp; @RecallOps</h2>
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {inc.developer_notes.map((n) => (
                <div key={n.id} className={`rounded-lg border p-3 text-xs ${n.author_role === 'agent' ? 'border-[#d9cffa] bg-[#f7f5ff]' : 'border-gray-200 bg-gray-50'}`}>
                  <div className="flex justify-between font-semibold">
                    <span className={n.author_role === 'agent' ? 'text-[#6d55bd]' : 'text-gray-900'}>{n.author_name}</span>
                    <span className="font-mono text-[10px] text-gray-400">{new Date(n.created_at).toLocaleTimeString()}</span>
                  </div>
                  <div className="mt-1 text-gray-800">
                    <MarkdownContent content={n.content} />
                  </div>
                </div>
              ))}
            </div>
            {role !== 'viewer' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!noteInput.trim()) return;
                  await api.post(`/incidents/${inc.id}/notes`, { content: noteInput.trim() });
                  setNoteInput('');
                  await load();
                }}
                className="mt-3 flex gap-2 border-t pt-3"
              >
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add note or ask @RecallOps..."
                  className="flex-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs"
                />
                <button type="submit" className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-white"><Send className="h-3.5 w-3.5" /></button>
              </form>
            )}
          </section>

          {/* Voice Calls & Automatic Escalations */}
          {((inc.call_records && inc.call_records.length > 0) || (inc.escalation_jobs && inc.escalation_jobs.length > 0)) && (
            <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
              <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
                <PhoneCall className="h-4 w-4 text-[#6d55bd]" /> On-Call Voice Calls &amp; Escalations
              </h2>
              {inc.call_records && inc.call_records.length > 0 && (
                <div className="space-y-2 text-xs">
                  {inc.call_records.map((cr) => (
                    <div key={cr.id} className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 space-y-1">
                      <div className="flex items-center justify-between font-medium">
                        <span>{cr.responder_name} ({cr.to_number_masked})</span>
                        <span className={`rounded px-1.5 py-0.5 uppercase text-[10px] font-semibold ${cr.acknowledged ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-700'}`}>
                          {cr.call_status}{cr.acknowledged ? ' · Acked' : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {cr.escalation_reason}
                        {cr.twilio_call_sid ? ` · SID ${cr.twilio_call_sid}` : ''}
                        {cr.call_duration_seconds !== null ? ` · ${cr.call_duration_seconds}s` : ''}
                      </div>
                      {cr.error_detail && <div className="text-[11px] text-red-600">{cr.error_detail}</div>}
                    </div>
                  ))}
                </div>
              )}
              {inc.escalation_jobs && inc.escalation_jobs.length > 0 && (
                <div className="space-y-1 text-[11px] text-gray-600">
                  {inc.escalation_jobs.map((ej) => (
                    <div key={ej.id} className="flex items-center justify-between rounded border border-gray-100 px-2.5 py-1">
                      <span>Escalation Job #{ej.id} · Step {ej.current_step_order}</span>
                      <span className="font-mono uppercase">{ej.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-gray-900 mb-3">Incident Timeline</h2>
            <ol className="space-y-3 border-l-2 border-[#ebe5ff] pl-4">
              {inc.timeline.map((ev) => (
                <li key={ev.id} className="relative text-xs">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-[#6d55bd]" />
                  <div className="flex justify-between text-[11px] text-gray-400">
                    <span className="font-semibold text-[#4a3e8a]">{ev.actor_name}</span>
                    <span className="font-mono">{new Date(ev.created_at).toLocaleTimeString()}</span>
                  </div>
                  <div className="font-medium text-gray-900">{ev.title}</div>
                  {ev.detail && <p className="text-gray-500 mt-0.5">{ev.detail}</p>}
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
};
