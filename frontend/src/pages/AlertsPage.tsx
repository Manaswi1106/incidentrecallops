import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Search, RefreshCw, Radio, Plus, Trash2, HeartPulse } from 'lucide-react';
import { api, apiUrl, wsUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, StatusBadge, UrgencyBadge } from '../components/StatusBadge';

type AlertTab = 'alerts' | 'sources' | 'routes' | 'heartbeats' | 'urgency' | 'grouping';

interface AlertRow {
  id: number;
  alert_key: string;
  title: string;
  source: string;
  urgency: string;
  status: string;
  service_name: string | null;
  occurrence_count: number;
  incident_id: number | null;
  assigned_responder_id: number | null;
  assigned_responder_name: string | null;
  created_at: string;
}

export const AlertsPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<AlertTab>('alerts');
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [urgencyFilter, setUrgencyFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [selected, setSelected] = useState<number[]>([]);
  const [liveMode, setLiveMode] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Sub-tab data
  const [sources, setSources] = useState<Array<{ id: number; name: string; source_type: string; enabled: boolean; last_event_at: string | null }>>([]);
  const [routes, setRoutes] = useState<Array<{ id: number; name: string; match_urgency: string | null; auto_create_incident: boolean }>>([]);
  const [heartbeats, setHeartbeats] = useState<Array<{ id: number; name: string; ping_token: string; interval_seconds: number; urgency: string; status: string; last_ping_at: string | null }>>([]);
  const [urgencyRules, setUrgencyRules] = useState<Array<{ id: number; name: string; match_field: string; match_value: string; urgency: string }>>([]);
  const [groupingRules, setGroupingRules] = useState<Array<{ id: number; name: string; group_by_service: boolean; group_by_signature: boolean; time_window_minutes: number }>>([]);
  const [users, setUsers] = useState<Array<{ id: number; name: string }>>([]);

  // Quick add forms
  const [newName, setNewName] = useState('');
  const [newParam, setNewParam] = useState('');

  const loadAlerts = async () => {
    const res = await api.get<{ total: number; items: AlertRow[] }>(
      `/alerts?search=${encodeURIComponent(search)}&status=${statusFilter}&urgency=${urgencyFilter}&sort_by=${sortBy}&sort_dir=${sortDir}&page=${page}&page_size=15`
    );
    setAlerts(res.items);
    setTotal(res.total);
  };

  const loadTab = async () => {
    if (tab === 'alerts') await loadAlerts();
    else if (tab === 'sources') setSources(await api.get('/alerts/sources'));
    else if (tab === 'routes') setRoutes(await api.get('/alerts/routes'));
    else if (tab === 'heartbeats') setHeartbeats(await api.get('/alerts/heartbeats'));
    else if (tab === 'urgency') setUrgencyRules(await api.get('/alerts/urgency-rules'));
    else if (tab === 'grouping') setGroupingRules(await api.get('/alerts/grouping-rules'));
  };

  useEffect(() => {
    loadTab().catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/users').then(setUsers).catch(() => {});
  }, [tab, search, statusFilter, urgencyFilter, sortBy, sortDir, page, workspace?.id]);

  useEffect(() => {
    if (!liveMode || !workspace) return;
    const ws = new WebSocket(wsUrl(`ws:${workspace.id}`));
    ws.onmessage = () => {
      if (tab === 'alerts') loadAlerts().catch(() => {});
    };
    return () => ws.close();
  }, [liveMode, workspace?.id, tab]);

  const handleBulk = async (action: string) => {
    if (selected.length === 0) return;
    await api.post('/alerts/bulk', {
      alert_ids: selected,
      action,
      group_leader_id: action === 'group' ? selected[0] : undefined,
    });
    setSelected([]);
    await loadAlerts();
  };

  const handlePageResponder = async (alertId: number) => {
    const res = await api.post<{ delivery_status: string; error_detail: string; channel: string }>(
      `/alerts/${alertId}/page`,
      { channel: 'in_app' }
    );
    if (res.delivery_status !== 'delivered') {
      setFeedback(`Paging not delivered (${res.channel}): ${res.error_detail}`);
    } else {
      setFeedback('In-app page notification delivered to responder.');
    }
    await loadAlerts();
  };

  const handleCallResponder = async (alertId: number) => {
    setFeedback(null);
    try {
      const res = await api.post<{ ok: boolean; call_status?: string; twilio_call_sid?: string; error?: string }>(
        `/alerts/${alertId}/call-responder`,
        {}
      );
      if (!res.ok) {
        setFeedback(`Voice call not placed: ${res.error || 'Unknown error'}`);
      } else {
        setFeedback(`Twilio call initiated (SID: ${res.twilio_call_sid}, status: ${res.call_status}).`);
      }
    } catch (err) {
      setFeedback(`Voice call failed: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleConvert = async (alertId: number) => {
    const res = await api.post<{ incident_id: number }>(`/alerts/${alertId}/convert-to-incident`, { severity: 'SEV2' });
    navigate(`/incidents/${res.incident_id}`);
  };

  const handlePollSentry = async () => {
    setFeedback(null);
    const res = await api.post<{ ok: boolean; error?: string; ingested?: unknown[] }>('/integrations/sentry/poll');
    if (!res.ok) {
      setFeedback(res.error || 'Sentry polling unavailable.');
    } else {
      setFeedback(`Polled Sentry: ${res.ingested?.length || 0} issue(s) processed.`);
      await loadAlerts();
    }
  };

  const toggleSelectAll = () => {
    if (selected.length === alerts.length) setSelected([]);
    else setSelected(alerts.map((a) => a.id));
  };

  const tabs: Array<{ id: AlertTab; label: string }> = [
    { id: 'alerts', label: 'Alerts' },
    { id: 'sources', label: 'Sources' },
    { id: 'routes', label: 'Routes' },
    { id: 'heartbeats', label: 'Heartbeats' },
    { id: 'urgency', label: 'Urgency' },
    { id: 'grouping', label: 'Grouping' },
  ];

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <Bell className="h-5 w-5 text-[#6d55bd]" /> Alerts
          </h1>
          <p className="text-xs text-gray-500">
            Ingest, deduplicate, group, and route incoming alerts from Sentry, OpenTelemetry, and Heartbeats.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLiveMode(!liveMode)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${
              liveMode ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-gray-200 bg-white text-gray-600'
            }`}
          >
            <Radio className={`h-3.5 w-3.5 ${liveMode ? 'animate-pulse' : ''}`} />
            Live mode: {liveMode ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={handlePollSentry}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Sync Sentry
          </button>
        </div>
      </div>

      {/* Horizontal Tab Bar */}
      <nav aria-label="Alerts sections" className="border-b border-gray-200 flex flex-wrap gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setTab(t.id); setFeedback(null); }}
            className={`border-b-2 px-3.5 py-2.5 text-xs font-medium transition-colors ${
              tab === t.id
                ? 'border-[#6d55bd] text-[#4a3e8a]'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {feedback && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-center justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="font-semibold underline">Dismiss</button>
        </div>
      )}

      {/* TAB 1: ALERTS TABLE */}
      {tab === 'alerts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search alerts..."
                  className="w-56 rounded-lg border border-gray-200 py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs">
                <option value="all">All Statuses</option>
                <option value="triggered">Triggered</option>
                <option value="acknowledged">Acknowledged</option>
                <option value="escalated">Escalated</option>
                <option value="resolved">Resolved</option>
              </select>
              <select value={urgencyFilter} onChange={(e) => setUrgencyFilter(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs">
                <option value="all">All Urgencies</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [sb, sd] = e.target.value.split(':');
                  setSortBy(sb);
                  setSortDir(sd as 'asc' | 'desc');
                }}
                className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs"
              >
                <option value="created_at:desc">Newest first</option>
                <option value="created_at:asc">Oldest first</option>
                <option value="urgency:desc">Urgency (High → Low)</option>
                <option value="status:asc">Status</option>
              </select>
            </div>

            {selected.length > 0 && role !== 'viewer' && (
              <div className="flex items-center gap-2 rounded-lg border border-[#d9cffa] bg-[#f7f5ff] px-3 py-1.5 text-xs">
                <span className="font-semibold text-[#4a3e8a]">{selected.length} selected</span>
                <button type="button" onClick={() => handleBulk('acknowledge')} className="hover:underline">Acknowledge</button>
                <button type="button" onClick={() => handleBulk('resolve')} className="hover:underline">Resolve</button>
                <button type="button" onClick={() => handleBulk('escalate')} className="hover:underline">Escalate</button>
                <button type="button" onClick={() => handleBulk('group')} className="hover:underline">Group</button>
              </div>
            )}
          </div>

          {alerts.length === 0 ? (
            <EmptyState
              title="No alerts recorded"
              description="Configure Sentry or OpenTelemetry webhook ingestion in Settings, or add an Alert Source."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
                  <tr>
                    <th className="p-3 w-8">
                      <input type="checkbox" checked={selected.length === alerts.length && alerts.length > 0} onChange={toggleSelectAll} aria-label="Select all alerts" />
                    </th>
                    <th className="p-3 font-medium">Alert ID</th>
                    <th className="p-3 font-medium">Alert Name</th>
                    <th className="p-3 font-medium">Source</th>
                    <th className="p-3 font-medium">Urgency</th>
                    <th className="p-3 font-medium">Created At</th>
                    <th className="p-3 font-medium">Status</th>
                    <th className="p-3 font-medium">Assigned Responder</th>
                    <th className="p-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {alerts.map((a) => (
                    <tr key={a.id} className="hover:bg-gray-50/70">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selected.includes(a.id)}
                          onChange={() =>
                            setSelected((prev) => (prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]))
                          }
                          aria-label={`Select ${a.alert_key}`}
                        />
                      </td>
                      <td className="p-3 font-mono font-semibold text-[#6d55bd]">
                        {a.alert_key}
                        {a.occurrence_count > 1 && (
                          <span className="ml-1 rounded bg-gray-100 px-1 text-[10px] text-gray-600">×{a.occurrence_count}</span>
                        )}
                      </td>
                      <td className="p-3 font-medium text-gray-900 max-w-xs truncate">{a.title}</td>
                      <td className="p-3 text-gray-600">{a.source}</td>
                      <td className="p-3"><UrgencyBadge urgency={a.urgency} /></td>
                      <td className="p-3 font-mono text-gray-500">{new Date(a.created_at).toLocaleString()}</td>
                      <td className="p-3"><StatusBadge status={a.status} /></td>
                      <td className="p-3">
                        <select
                          aria-label={`Assign responder for ${a.alert_key}`}
                          value={a.assigned_responder_id || ''}
                          onChange={async (e) => {
                            await api.post(`/alerts/${a.id}/assign`, { responder_id: Number(e.target.value) });
                            await loadAlerts();
                          }}
                          className="rounded border border-gray-200 px-2 py-1 text-xs bg-white"
                        >
                          <option value="">Unassigned</option>
                          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" onClick={() => api.post(`/alerts/${a.id}/acknowledge`).then(loadAlerts)} className="rounded border border-gray-200 px-2 py-1 hover:bg-gray-100">Ack</button>
                          <button type="button" onClick={() => api.post(`/alerts/${a.id}/resolve`).then(loadAlerts)} className="rounded border border-gray-200 px-2 py-1 hover:bg-gray-100">Resolve</button>
                          <button type="button" onClick={() => handlePageResponder(a.id)} className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-amber-800 hover:bg-amber-100">Start Paging</button>
                          <button type="button" onClick={() => handleCallResponder(a.id)} className="rounded border border-gray-200 bg-white px-2 py-1 text-gray-700 hover:bg-gray-100">Call Responder</button>
                          <button type="button" onClick={() => handleConvert(a.id)} className="rounded bg-[#6d55bd] px-2 py-1 font-medium text-white hover:bg-[#4a3e8a]">
                            {a.incident_id ? 'Open Incident' : 'Convert to Incident'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {total > 15 && (
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>Showing page {page} of {Math.ceil(total / 15)} ({total} alerts)</span>
              <div className="flex gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded border px-3 py-1 disabled:opacity-40">Prev</button>
                <button type="button" disabled={page * 15 >= total} onClick={() => setPage((p) => p + 1)} className="rounded border px-3 py-1 disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SOURCES */}
      {tab === 'sources' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs">
            <div className="font-semibold text-gray-900">Webhook Ingestion Endpoints (Workspace #{workspace?.id})</div>
            <div className="mt-1 font-mono text-gray-700">Sentry: POST {apiUrl(`/integrations/sentry/webhook/${workspace?.id}`)}</div>
            <div className="mt-0.5 font-mono text-gray-700">OpenTelemetry: POST {apiUrl(`/integrations/otel/ingest/${workspace?.id}`)}</div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              await api.post('/alerts/sources', { name: newName, source_type: newParam || 'sentry' });
              setNewName('');
              loadTab();
            }}
            className="flex flex-wrap gap-2"
          >
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Source name..." className="rounded-lg border px-3 py-1.5 text-xs" required />
            <select value={newParam || 'sentry'} onChange={(e) => setNewParam(e.target.value)} className="rounded-lg border px-3 py-1.5 text-xs">
              <option value="sentry">Sentry</option>
              <option value="opentelemetry">OpenTelemetry</option>
              <option value="webhook">Generic Webhook</option>
            </select>
            <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white">
              <Plus className="h-3.5 w-3.5" /> Add Source
            </button>
          </form>

          <div className="space-y-2">
            {sources.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl border border-gray-200 p-3.5 text-xs">
                <div>
                  <div className="font-semibold text-gray-900">{s.name}</div>
                  <div className="text-gray-500">Type: {s.source_type} · Last event: {s.last_event_at ? new Date(s.last_event_at).toLocaleString() : 'Never'}</div>
                </div>
                <button type="button" onClick={() => api.del(`/alerts/sources/${s.id}`).then(loadTab)} className="text-red-600 hover:underline">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: ROUTES */}
      {tab === 'routes' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              await api.post('/alerts/routes', { name: newName, match_urgency: newParam || 'high', auto_create_incident: true });
              setNewName('');
              loadTab();
            }}
            className="flex flex-wrap gap-2"
          >
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Route rule name..." className="rounded-lg border px-3 py-1.5 text-xs" required />
            <select value={newParam || 'high'} onChange={(e) => setNewParam(e.target.value)} className="rounded-lg border px-3 py-1.5 text-xs">
              <option value="high">Match urgency: High</option>
              <option value="medium">Match urgency: Medium</option>
              <option value="low">Match urgency: Low</option>
            </select>
            <button type="submit" className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white">Add Route</button>
          </form>
          {routes.map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-xl border border-gray-200 p-3.5 text-xs">
              <span><strong>{r.name}</strong> (urgency: {r.match_urgency || 'any'})</span>
              <button type="button" onClick={() => api.del(`/alerts/routes/${r.id}`).then(loadTab)} className="text-red-600"><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
        </div>
      )}

      {/* TAB 4: HEARTBEATS */}
      {tab === 'heartbeats' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              await api.post('/alerts/heartbeats', { name: newName, interval_seconds: Number(newParam) || 300, urgency: 'high' });
              setNewName('');
              setNewParam('');
              loadTab();
            }}
            className="flex flex-wrap gap-2"
          >
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Monitor name (e.g. billing-cron)" className="rounded-lg border px-3 py-1.5 text-xs" required />
            <input type="number" value={newParam} onChange={(e) => setNewParam(e.target.value)} placeholder="Interval seconds (300)" className="rounded-lg border px-3 py-1.5 text-xs w-44" />
            <button type="submit" className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white">Create Heartbeat</button>
          </form>
          {heartbeats.map((hb) => (
            <div key={hb.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 p-4 text-xs">
              <div>
                <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                  <HeartPulse className="h-4 w-4 text-[#6d55bd]" /> {hb.name}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${hb.status === 'active' ? 'bg-emerald-50 text-emerald-700' : hb.status === 'expired' ? 'bg-red-50 text-red-700' : 'bg-gray-100 text-gray-600'}`}>
                    {hb.status}
                  </span>
                </div>
                <div className="mt-1 font-mono text-[11px] text-gray-500">
                  POST {apiUrl(`/alerts/heartbeats/${hb.ping_token}/ping`)} · Interval: {hb.interval_seconds}s
                </div>
              </div>
              <button
                type="button"
                onClick={() => api.post(`/alerts/heartbeats/${hb.ping_token}/ping`).then(loadTab)}
                className="rounded-lg border border-gray-200 px-3 py-1.5 font-medium hover:bg-gray-50"
              >
                Send Ping Now
              </button>
            </div>
          ))}
        </div>
      )}

      {/* TAB 6: URGENCY */}
      {tab === 'urgency' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim() || !newParam.trim()) return;
              await api.post('/alerts/urgency-rules', { name: newName, match_field: 'title_contains', match_value: newParam, urgency: 'high' });
              setNewName('');
              setNewParam('');
              loadTab();
            }}
            className="flex flex-wrap gap-2"
          >
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Rule name..." className="rounded-lg border px-3 py-1.5 text-xs" required />
            <input type="text" value={newParam} onChange={(e) => setNewParam(e.target.value)} placeholder="Match keyword in title..." className="rounded-lg border px-3 py-1.5 text-xs" required />
            <button type="submit" className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white">Add Urgency Rule</button>
          </form>
          {urgencyRules.map((u) => (
            <div key={u.id} className="rounded-xl border border-gray-200 p-3.5 text-xs flex justify-between">
              <span><strong>{u.name}</strong> ({u.match_field} = &ldquo;{u.match_value}&rdquo;)</span>
              <UrgencyBadge urgency={u.urgency} />
            </div>
          ))}
        </div>
      )}

      {/* TAB 7: GROUPING */}
      {tab === 'grouping' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newName.trim()) return;
              await api.post('/alerts/grouping-rules', { name: newName, group_by_service: true, group_by_signature: true, time_window_minutes: Number(newParam) || 15 });
              setNewName('');
              setNewParam('');
              loadTab();
            }}
            className="flex flex-wrap gap-2"
          >
            <input type="text" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Grouping rule name..." className="rounded-lg border px-3 py-1.5 text-xs" required />
            <input type="number" value={newParam} onChange={(e) => setNewParam(e.target.value)} placeholder="Window mins (15)" className="rounded-lg border px-3 py-1.5 text-xs w-36" />
            <button type="submit" className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white">Add Grouping Rule</button>
          </form>
          {groupingRules.map((g) => (
            <div key={g.id} className="rounded-xl border border-gray-200 p-3.5 text-xs flex justify-between">
              <span><strong>{g.name}</strong> · Window: {g.time_window_minutes}m</span>
              <span className="text-gray-500">Service + Signature + Env</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
