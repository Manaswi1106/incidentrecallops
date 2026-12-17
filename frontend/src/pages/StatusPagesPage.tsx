import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, RefreshCw, Plus } from 'lucide-react';
import { api, wsUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, SeverityBadge } from '../components/StatusBadge';

interface StatusService {
  id: number;
  name: string;
  slug: string;
  environment: string;
  health_endpoint: string;
  current_status: string;
  last_checked_at: string | null;
  uptime_percentage: number | null;
  check_count: number;
}

interface StatusOverview {
  services: StatusService[];
  active_incidents: Array<{ id: number; incident_key: string; title: string; severity: string; status: string; created_at: string }>;
  previous_incidents: Array<{ id: number; incident_key: string; title: string; severity: string; status: string; resolved_at: string | null }>;
  maintenance: Array<{ id: number; title: string; message: string; starts_at: string; ends_at: string; status: string }>;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  operational: { label: 'Operational', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  degraded: { label: 'Degraded Performance', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  partial_outage: { label: 'Partial Outage', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  major_outage: { label: 'Major Outage', cls: 'bg-red-50 text-red-700 border-red-200' },
  maintenance: { label: 'Under Maintenance', cls: 'bg-[#ebe5ff] text-[#4a3e8a] border-[#d9cffa]' },
  unknown: { label: 'Unknown', cls: 'bg-gray-100 text-gray-600 border-gray-200' },
};

export const StatusPagesPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const [data, setData] = useState<StatusOverview | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const [maintTitle, setMaintTitle] = useState('');
  const [maintMsg, setMaintMsg] = useState('');
  const [maintStart, setMaintStart] = useState('');
  const [maintEnd, setMaintEnd] = useState('');

  const load = async () => {
    setData(await api.get<StatusOverview>('/catalogs/status-page'));
  };

  useEffect(() => {
    load().catch(() => {});
  }, [workspace?.id]);

  useEffect(() => {
    if (!workspace) return;
    const ws = new WebSocket(wsUrl(`ws:${workspace.id}`));
    ws.onmessage = () => load().catch(() => {});
    return () => ws.close();
  }, [workspace?.id]);

  const runHealthCheck = async (id: number) => {
    setCheckingId(id);
    try {
      await api.post(`/catalogs/services/${id}/check-health`);
      await load();
    } finally {
      setCheckingId(null);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <Activity className="h-5 w-5 text-[#6d55bd]" /> Status Pages
        </h1>
        <p className="text-xs text-gray-500">
          Real-time service health derived from configured health probes, uptime history, and authorized status updates.
        </p>
      </div>

      {/* Services Health Grid */}
      {!data || data.services.length === 0 ? (
        <EmptyState
          title="No services registered"
          description="Register services with health endpoints in Catalogs to monitor live availability and uptime."
          action={<Link to="/catalogs" className="text-xs font-semibold text-[#6d55bd] underline">Go to Catalogs →</Link>}
        />
      ) : (
        <div className="space-y-3">
          {data.services.map((s) => {
            const st = STATUS_BADGE[s.current_status] || STATUS_BADGE.unknown;
            return (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-gray-900">{s.name}</span>
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-mono text-gray-600">{s.environment}</span>
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${st.cls}`}>{st.label}</span>
                  </div>
                  <div className="mt-1 text-xs text-gray-500">
                    Endpoint: <span className="font-mono">{s.health_endpoint || 'Not configured'}</span> ·{' '}
                    Uptime: <strong>{s.uptime_percentage !== null ? `${s.uptime_percentage}% (${s.check_count} checks)` : 'No check data'}</strong> ·{' '}
                    Last checked: {s.last_checked_at ? new Date(s.last_checked_at).toLocaleString() : 'Never'}
                  </div>
                </div>

                {role !== 'viewer' && (
                  <div className="flex items-center gap-2 text-xs">
                    <button
                      type="button"
                      disabled={checkingId === s.id}
                      onClick={() => runHealthCheck(s.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 font-medium hover:bg-gray-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${checkingId === s.id ? 'animate-spin' : ''}`} /> Check Health
                    </button>
                    <select
                      aria-label={`Manual status for ${s.name}`}
                      value={s.current_status}
                      onChange={async (e) => {
                        await api.post(`/catalogs/services/${s.id}/manual-status`, { status: e.target.value, detail: 'Manual status update' });
                        await load();
                      }}
                      className="rounded-lg border border-gray-200 px-2.5 py-1.5"
                    >
                      <option value="operational">Operational</option>
                      <option value="degraded">Degraded</option>
                      <option value="partial_outage">Partial Outage</option>
                      <option value="major_outage">Major Outage</option>
                      <option value="maintenance">Maintenance</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Active & Previous Incidents + Maintenance */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-gray-900">Active &amp; Recent Incidents</h2>
          {data?.active_incidents.length === 0 && data?.previous_incidents.length === 0 ? (
            <p className="text-xs text-gray-500">No incident history recorded.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {data?.active_incidents.map((i) => (
                <Link key={i.id} to={`/incidents/${i.id}`} className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50/40 p-3">
                  <span><strong className="font-mono text-[#6d55bd]">{i.incident_key}</strong> · {i.title}</span>
                  <SeverityBadge severity={i.severity} />
                </Link>
              ))}
              {data?.previous_incidents.map((i) => (
                <Link key={i.id} to={`/incidents/${i.id}`} className="flex items-center justify-between rounded-lg border border-gray-100 p-3 text-gray-600">
                  <span><strong className="font-mono text-[#6d55bd]">{i.incident_key}</strong> · {i.title}</span>
                  <span className="text-emerald-700 font-medium">Resolved</span>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
          <h2 className="text-sm font-semibold text-gray-900">Scheduled Maintenance</h2>
          {role !== 'viewer' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!maintTitle.trim() || !maintStart || !maintEnd) return;
                await api.post('/catalogs/maintenance', {
                  title: maintTitle,
                  message: maintMsg,
                  starts_at: new Date(maintStart).toISOString(),
                  ends_at: new Date(maintEnd).toISOString(),
                });
                setMaintTitle('');
                setMaintMsg('');
                await load();
              }}
              className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs"
            >
              <input type="text" required value={maintTitle} onChange={(e) => setMaintTitle(e.target.value)} placeholder="Maintenance title..." className="w-full rounded border bg-white px-2.5 py-1.5" />
              <div className="grid grid-cols-2 gap-2">
                <input type="datetime-local" required value={maintStart} onChange={(e) => setMaintStart(e.target.value)} className="rounded border bg-white px-2 py-1" />
                <input type="datetime-local" required value={maintEnd} onChange={(e) => setMaintEnd(e.target.value)} className="rounded border bg-white px-2 py-1" />
              </div>
              <button type="submit" className="inline-flex items-center gap-1 rounded bg-[#6d55bd] px-3 py-1 font-semibold text-white">
                <Plus className="h-3.5 w-3.5" /> Schedule Maintenance
              </button>
            </form>
          )}
          {(data?.maintenance || []).map((m) => (
            <div key={m.id} className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] p-3 text-xs">
              <div className="font-semibold text-[#4a3e8a]">{m.title}</div>
              <div className="text-gray-600 mt-0.5">{new Date(m.starts_at).toLocaleString()} → {new Date(m.ends_at).toLocaleString()}</div>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
};
