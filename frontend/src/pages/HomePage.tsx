import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search, Clock, ArrowUpRight, AlertTriangle } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { api, wsUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, SeverityBadge, StatusBadge } from '../components/StatusBadge';

interface HomeData {
  active_incidents: Array<{
    id: number;
    incident_key: string;
    title: string;
    severity: string;
    status: string;
    description: string;
    service_name: string;
    duration_minutes: number;
    created_at: string;
  }>;
  insights: {
    year: number;
    month: number;
    scope: string;
    incidents_created: number;
    incidents_created_pct_change: number | null;
    incidents_resolved: number;
    incidents_resolved_pct_change: number | null;
    avg_resolution_minutes: number | null;
    avg_resolution_pct_change: number | null;
    heatmap: Array<{ date: string; day: number; count: number }>;
    monthly_trends: Array<{ month: string; created: number; resolved: number }>;
  };
}

interface ServiceItem {
  id: number;
  name: string;
}

function formatDuration(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

function getGreeting(): string {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

export const HomePage: React.FC = () => {
  const { user, workspace, role } = useAuth();
  const navigate = useNavigate();
  const now = new Date();
  const [scope, setScope] = useState<'all' | 'mine'>('all');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [data, setData] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  // Create Incident Modal State
  const [createOpen, setCreateOpen] = useState(false);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSeverity, setNewSeverity] = useState('SEV2');
  const [newServiceId, setNewServiceId] = useState<string>('');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState('');

  const load = async () => {
    try {
      const res = await api.get<HomeData>(`/dashboard/home?scope=${scope}&year=${year}&month=${month}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => setLoading(false));
  }, [scope, year, month, workspace?.id]);

  useEffect(() => {
    if (!workspace) return;
    const ws = new WebSocket(wsUrl(`ws:${workspace.id}`));
    ws.onmessage = () => {
      load().catch(() => {});
    };
    return () => ws.close();
  }, [workspace?.id, scope, year, month]);

  const openCreateModal = () => {
    setCreateOpen(true);
    api.get<ServiceItem[]>('/catalogs/services').then(setServices).catch(() => {});
  };

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setCreateErr('');
    try {
      const created = await api.post<{ id: number }>('/incidents', {
        title: newTitle.trim(),
        description: newDesc.trim(),
        severity: newSeverity,
        service_id: newServiceId ? Number(newServiceId) : null,
      });
      setCreateOpen(false);
      setNewTitle('');
      setNewDesc('');
      navigate(`/incidents/${created.id}`);
    } catch (err) {
      setCreateErr(err instanceof Error ? err.message : 'Failed to create incident');
    } finally {
      setCreating(false);
    }
  };

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const filteredActive = (data?.active_incidents || []).filter(
    (inc) =>
      !searchTerm.trim() ||
      inc.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inc.incident_key.toLowerCase().includes(searchTerm.toLowerCase()) ||
      inc.service_name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const renderDelta = (pct: number | null) => {
    if (pct === null) {
      return <span className="text-[11px] text-gray-400">Insufficient data</span>;
    }
    const pos = pct > 0;
    return (
      <span className={`text-[11px] font-medium ${pos ? 'text-amber-700' : 'text-emerald-700'}`}>
        {pos ? `+${pct}%` : `${pct}%`} vs prev period
      </span>
    );
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-8">
      {/* Header matching Screenshot 1 */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 pb-6">
        <div className="flex items-center gap-3.5">
          <span
            className="flex h-11 w-11 items-center justify-center rounded-full text-sm font-semibold text-white shadow-sm"
            style={{ backgroundColor: user?.avatar_color || '#6d55bd' }}
          >
            {initials}
          </span>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">
              {getGreeting()}, {user?.name}
            </h1>
            <p className="text-xs text-gray-500">
              Workspace: <strong className="font-medium text-gray-700">{workspace?.name}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-gray-400" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter active incidents..."
              className="w-60 rounded-lg border border-gray-200 bg-white py-2 pl-8 pr-3 text-xs focus:border-[#6d55bd] focus:outline-none"
            />
          </div>
          {role !== 'viewer' && (
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#6d55bd] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4a3e8a] shadow-sm"
            >
              <Plus className="h-3.5 w-3.5" /> Create Incident
            </button>
          )}
        </div>
      </header>

      {/* Active Incidents Section */}
      <section aria-labelledby="active-incidents-heading">
        <div className="flex items-center justify-between mb-3">
          <h2 id="active-incidents-heading" className="text-sm font-semibold text-gray-900">
            Active Incidents ({filteredActive.length})
          </h2>
          <Link to="/incidents" className="text-xs font-medium text-[#6d55bd] hover:underline">
            View all incidents →
          </Link>
        </div>

        {loading ? (
          <div className="rounded-xl border border-gray-200 p-8 text-center text-xs text-gray-500">
            Loading workspace dashboard...
          </div>
        ) : filteredActive.length === 0 ? (
          <EmptyState
            title="No active incidents"
            description="Your workspace has no open active or investigating incidents. Connect Sentry or OpenTelemetry, or create an incident manually."
          />
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredActive.map((inc) => (
              <Link
                key={inc.id}
                to={`/incidents/${inc.id}`}
                className="group rounded-xl border border-gray-200 bg-white p-4 shadow-sm transition-all hover:border-[#d9cffa] hover:shadow"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-[#6d55bd] group-hover:underline">
                      {inc.incident_key}
                    </span>
                    <SeverityBadge severity={inc.severity} />
                  </div>
                  <StatusBadge status={inc.status} />
                </div>
                <h3 className="mt-2.5 text-sm font-semibold text-gray-900 line-clamp-1">{inc.title}</h3>
                <p className="mt-1 text-xs text-gray-500 line-clamp-2">{inc.description || 'No description provided.'}</p>
                <div className="mt-3 flex items-center justify-between border-t border-gray-100 pt-2.5 text-[11px] text-gray-500">
                  <span>Service: <strong className="font-medium text-gray-700">{inc.service_name}</strong></span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Clock className="h-3 w-3 text-gray-400" />
                    {formatDuration(inc.duration_minutes)}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Incident Insights Section */}
      <section aria-labelledby="insights-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 id="insights-heading" className="text-sm font-semibold text-gray-900">
              Incident Insights
            </h2>
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-md px-3 py-1 font-medium ${scope === 'all' ? 'bg-white text-[#4a3e8a] shadow-sm' : 'text-gray-600'}`}
              >
                All Incidents
              </button>
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`rounded-md px-3 py-1 font-medium ${scope === 'mine' ? 'bg-white text-[#4a3e8a] shadow-sm' : 'text-gray-600'}`}
              >
                My Incidents
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <select
              aria-label="Select reporting month"
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
            >
              {Array.from({ length: 12 }, (_, idx) => (
                <option key={idx + 1} value={idx + 1}>
                  {new Date(2026, idx, 1).toLocaleString('en', { month: 'long' })}
                </option>
              ))}
            </select>
            <select
              aria-label="Select reporting year"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs"
            >
              {[now.getFullYear() - 1, now.getFullYear(), now.getFullYear() + 1].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 3 Dynamic KPI Cards */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-gray-500">Incidents Created</div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-semibold text-gray-900">
                {data?.insights.incidents_created ?? 0}
              </span>
              {renderDelta(data?.insights.incidents_created_pct_change ?? null)}
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-gray-500">Incidents Resolved</div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-semibold text-gray-900">
                {data?.insights.incidents_resolved ?? 0}
              </span>
              {renderDelta(data?.insights.incidents_resolved_pct_change ?? null)}
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-gray-500">Average Resolution Time</div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-2xl font-semibold text-gray-900">
                {data?.insights.avg_resolution_minutes !== null && data?.insights.avg_resolution_minutes !== undefined
                  ? `${data.insights.avg_resolution_minutes}m`
                  : '—'}
              </span>
              {renderDelta(data?.insights.avg_resolution_pct_change ?? null)}
            </div>
          </div>
        </div>

        {/* Activity Heatmap + Monthly Trends */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-gray-900">Incident Activity Heatmap</h3>
              <span className="text-[11px] text-gray-400">Daily creation count</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {(data?.insights.heatmap || []).map((cell) => {
                const bg =
                  cell.count === 0
                    ? 'bg-gray-100 text-gray-400'
                    : cell.count === 1
                    ? 'bg-[#ebe5ff] text-[#4a3e8a]'
                    : cell.count === 2
                    ? 'bg-[#b9a5ef] text-white'
                    : 'bg-[#6d55bd] text-white';
                return (
                  <div
                    key={cell.date}
                    title={`${cell.date}: ${cell.count} incident(s)`}
                    className={`flex h-8 items-center justify-center rounded text-[11px] font-mono ${bg}`}
                  >
                    {cell.day}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-semibold text-gray-900">Monthly Trends (6 Months)</h3>
              <Link to="/metrics" className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[#6d55bd] hover:underline">
                Full metrics <ArrowUpRight className="h-3 w-3" />
              </Link>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.insights.monthly_trends || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="created" name="Created" fill="#8d6fde" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="resolved" name="Resolved" fill="#10b981" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </section>

      {/* Create Incident Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-gray-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-[#6d55bd]" /> Create Incident
              </h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-xs text-gray-500 hover:text-gray-900">
                Close
              </button>
            </div>
            {createErr && <div className="mt-3 rounded-lg bg-red-50 p-2 text-xs text-red-700">{createErr}</div>}
            <form onSubmit={handleCreateIncident} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700">Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Describe the incident..."
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-700">Severity</label>
                  <select
                    value={newSeverity}
                    onChange={(e) => setNewSeverity(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="SEV0">SEV0</option>
                    <option value="SEV1">SEV1</option>
                    <option value="SEV2">SEV2</option>
                    <option value="SEV3">SEV3</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-700">Affected Service</label>
                  <select
                    value={newServiceId}
                    onChange={(e) => setNewServiceId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="">Unassigned</option>
                    {services.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700">Description</label>
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg px-4 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-[#6d55bd] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4a3e8a] disabled:opacity-50"
                >
                  {creating ? 'Creating & Investigating...' : 'Create Incident'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
