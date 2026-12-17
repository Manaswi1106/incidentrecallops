import React, { useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';

interface MetricsPayload {
  scope?: string;
  counts_by_mode?: { production: number; simulation: number };
  kpis: {
    total_incidents: number;
    active_incidents: number;
    resolved_incidents: number;
    mttd_minutes: number | null;
    mtta_minutes: number | null;
    mttr_minutes: number | null;
    recurrence_rate_pct: number | null;
    alert_volume: number;
    historical_memories_retrieved?: number;
    incidents_with_historical_matches?: number;
    successful_attempts: number;
    failed_attempts: number;
    inconclusive_attempts?: number;
    retrospective_completion_rate_pct: number | null;
    retrospectives_approved_retained?: number;
  };
  resolution_time_comparison?: {
    with_hindsight_mttr_minutes: number | null;
    with_hindsight_samples: number;
    without_hindsight_mttr_minutes: number | null;
    without_hindsight_samples: number;
    sufficient_data: boolean;
  };
  repeated_categories?: Array<{ category: string; count: number }>;
  severity_distribution: Array<{ severity: string; count: number }>;
  incident_frequency: Array<{ date: string; count: number }>;
  responder_workload: Array<{ responder: string; incidents: number }>;
  incidents_by_service: Array<{ service: string; count: number }>;
  runbook_effectiveness: Array<{ code: string; title: string; success_count: number; failure_count: number; sample_count?: number; effectiveness_pct: number | null }>;
}

const PIE_COLORS = ['#991b1b', '#c62424', '#d97706', '#6d55bd'];

export const MetricsPage: React.FC = () => {
  const { workspace } = useAuth();
  const [data, setData] = useState<MetricsPayload | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [teamId, setTeamId] = useState('');
  const [appId, setAppId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [scope, setScope] = useState<'production' | 'simulation' | 'all'>('production');
  const [teams, setTeams] = useState<Array<{ id: number; name: string }>>([]);
  const [apps, setApps] = useState<Array<{ id: number; name: string }>>([]);
  const [services, setServices] = useState<Array<{ id: number; name: string }>>([]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (dateFrom) p.set('date_from', new Date(dateFrom).toISOString());
    if (dateTo) p.set('date_to', new Date(dateTo).toISOString());
    if (teamId) p.set('team_id', teamId);
    if (appId) p.set('application_id', appId);
    if (serviceId) p.set('service_id', serviceId);
    p.set('scope', scope);
    api.get<MetricsPayload>(`/metrics?${p.toString()}`).then(setData).catch(() => {});
  }, [dateFrom, dateTo, teamId, appId, serviceId, scope, workspace?.id]);

  useEffect(() => {
    api.get<Array<{ id: number; name: string }>>('/catalogs/teams').then(setTeams).catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/applications').then(setApps).catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/services').then(setServices).catch(() => {});
  }, [workspace?.id]);

  const kpis = data?.kpis;
  const fmt = (val: number | null | undefined, suffix = '') =>
    val === null || val === undefined ? '—' : `${val}${suffix}`;

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <BarChart3 className="h-5 w-5 text-[#6d55bd]" /> Metrics
          </h1>
          <p className="text-xs text-gray-500">
            Real-time reliability analytics computed strictly from stored incident timestamps, alerts, and runbook runs.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <select aria-label="Incident scope" value={scope} onChange={(e) => setScope(e.target.value as 'production' | 'simulation' | 'all')} className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] px-2.5 py-1.5 font-medium text-[#4a3e8a]">
            <option value="production">Production ({data?.counts_by_mode?.production ?? 0})</option>
            <option value="simulation">Simulation ({data?.counts_by_mode?.simulation ?? 0})</option>
            <option value="all">All Modes</option>
          </select>
          <input type="date" aria-label="Date from" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
          <input type="date" aria-label="Date to" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="rounded-lg border px-2.5 py-1.5" />
          <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="rounded-lg border px-2.5 py-1.5">
            <option value="">All Teams</option>
            {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select value={appId} onChange={(e) => setAppId(e.target.value)} className="rounded-lg border px-2.5 py-1.5">
            <option value="">All Applications</option>
            {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="rounded-lg border px-2.5 py-1.5">
            <option value="">All Services</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-3.5 grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'Total Incidents', val: fmt(kpis?.total_incidents) },
          { label: 'Active / Resolved', val: `${kpis?.active_incidents ?? 0} / ${kpis?.resolved_incidents ?? 0}` },
          { label: 'MTTD', val: fmt(kpis?.mttd_minutes, 'm') },
          { label: 'MTTA', val: fmt(kpis?.mtta_minutes, 'm') },
          { label: 'MTTR', val: fmt(kpis?.mttr_minutes, 'm') },
          { label: 'Recurrence Rate', val: fmt(kpis?.recurrence_rate_pct, '%') },
          { label: 'Alert Volume', val: fmt(kpis?.alert_volume) },
          { label: 'Succeeded Fixes', val: fmt(kpis?.successful_attempts) },
          { label: 'Failed Fixes', val: fmt(kpis?.failed_attempts) },
          { label: 'Retro Completion', val: fmt(kpis?.retrospective_completion_rate_pct, '%') },
          { label: 'Memories Recalled', val: fmt(kpis?.historical_memories_retrieved) },
          { label: 'Matched Incidents', val: fmt(kpis?.incidents_with_historical_matches) },
          { label: 'Retros Retained', val: fmt(kpis?.retrospectives_approved_retained) },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="text-[11px] font-medium text-gray-500">{card.label}</div>
            <div className="mt-1.5 text-xl font-semibold text-gray-900 font-mono">{card.val}</div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-xs font-semibold text-gray-900 mb-3">Incident Frequency Over Time</h2>
          {data?.incident_frequency.length ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.incident_frequency}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="count" stroke="#6d55bd" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-gray-400">No incident timestamp data in range</div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-xs font-semibold text-gray-900 mb-3">Severity Distribution</h2>
          {data?.severity_distribution.length ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={data.severity_distribution} dataKey="count" nameKey="severity" cx="50%" cy="50%" outerRadius={78} label>
                    {data.severity_distribution.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-gray-400">No severity records yet</div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-xs font-semibold text-gray-900 mb-3">Responder Workload</h2>
          {data?.responder_workload.length ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.responder_workload}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="responder" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="incidents" fill="#8d6fde" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-gray-400">No assigned commanders yet</div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-xs font-semibold text-gray-900 mb-3">Runbook Effectiveness</h2>
          {data?.runbook_effectiveness.length ? (
            <div className="space-y-2 text-xs">
              {data.runbook_effectiveness.map((rb) => (
                <div key={rb.code} className="flex items-center justify-between rounded-lg border border-gray-100 p-2.5">
                  <span><strong className="font-mono text-[#6d55bd]">{rb.code}</strong> · {rb.title}</span>
                  <span className="font-mono">{rb.effectiveness_pct !== null ? `${rb.effectiveness_pct}% (${rb.success_count}/${rb.sample_count ?? (rb.success_count + rb.failure_count)} samples)` : '0 samples'}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="h-56 flex items-center justify-center text-xs text-gray-400">No runbooks cataloged</div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-xs font-semibold text-gray-900 mb-3">Resolution Time Comparison (Hindsight)</h2>
          {data?.resolution_time_comparison?.sufficient_data ? (
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] p-4">
                <div className="text-[#4a3e8a] font-medium">With Hindsight Match</div>
                <div className="mt-1 text-2xl font-semibold font-mono text-[#4a3e8a]">{data.resolution_time_comparison.with_hindsight_mttr_minutes}m</div>
                <div className="mt-1 text-[11px] text-gray-500">{data.resolution_time_comparison.with_hindsight_samples} resolved incident(s)</div>
              </div>
              <div className="rounded-lg border border-gray-200 bg-gray-50 p-4">
                <div className="text-gray-600 font-medium">Without Hindsight Match</div>
                <div className="mt-1 text-2xl font-semibold font-mono text-gray-900">{data.resolution_time_comparison.without_hindsight_mttr_minutes}m</div>
                <div className="mt-1 text-[11px] text-gray-500">{data.resolution_time_comparison.without_hindsight_samples} resolved incident(s)</div>
              </div>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-gray-200 p-4 text-xs text-gray-500 space-y-1">
              <div className="font-semibold text-gray-700">Insufficient data for side-by-side MTTR comparison</div>
              <div>
                With Hindsight: {data?.resolution_time_comparison?.with_hindsight_samples ?? 0} sample(s) · Without Hindsight: {data?.resolution_time_comparison?.without_hindsight_samples ?? 0} sample(s). Both groups need resolved timestamps in the selected scope.
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="text-xs font-semibold text-gray-900 mb-3">Repeated Incident Categories</h2>
          {data?.repeated_categories && data.repeated_categories.length > 0 ? (
            <div className="space-y-2 text-xs">
              {data.repeated_categories.map((cat) => (
                <div key={cat.category} className="flex items-center justify-between rounded-lg border border-gray-100 p-2.5">
                  <span className="text-gray-800">{cat.category}</span>
                  <span className="rounded bg-[#ebe5ff] px-2 py-0.5 font-mono font-semibold text-[#4a3e8a]">{cat.count} incidents</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="h-32 flex items-center justify-center text-xs text-gray-400">No repeated categories yet in selected scope</div>
          )}
        </div>
      </div>
    </div>
  );
};
