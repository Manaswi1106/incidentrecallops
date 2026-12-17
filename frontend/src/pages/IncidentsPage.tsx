import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Plus, Search, Clock } from 'lucide-react';
import { api, wsUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, SeverityBadge, StatusBadge } from '../components/StatusBadge';

interface IncidentRow {
  id: number;
  incident_key: string;
  title: string;
  description: string;
  severity: string;
  status: string;
  service_name: string | null;
  team_name: string | null;
  commander_name: string | null;
  duration_minutes: number;
  created_at: string;
  is_simulation?: boolean;
}

export const IncidentsPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const navigate = useNavigate();
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [statusTab, setStatusTab] = useState('all');
  const [severity, setSeverity] = useState('all');
  const [serviceId, setServiceId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [search, setSearch] = useState('');
  const [services, setServices] = useState<Array<{ id: number; name: string; application_id: number | null }>>([]);
  const [apps, setApps] = useState<Array<{ id: number; name: string }>>([]);
  const [teams, setTeams] = useState<Array<{ id: number; name: string }>>([]);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSev, setNewSev] = useState('SEV2');
  const [newSvc, setNewSvc] = useState('');
  const [newApp, setNewApp] = useState('');
  const [newErr, setNewErr] = useState('');
  const [newSim, setNewSim] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = async () => {
    const params = new URLSearchParams({ status: statusTab, severity, search });
    if (serviceId) params.set('service_id', serviceId);
    if (teamId) params.set('team_id', teamId);
    const data = await api.get<IncidentRow[]>(`/incidents?${params.toString()}`);
    setIncidents(data);
  };

  useEffect(() => {
    load().catch(() => {});
    api.get<Array<{ id: number; name: string; application_id: number | null }>>('/catalogs/services').then(setServices).catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/applications').then(setApps).catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/teams').then(setTeams).catch(() => {});
  }, [statusTab, severity, serviceId, teamId, search, workspace?.id]);

  useEffect(() => {
    if (!workspace) return;
    const ws = new WebSocket(wsUrl(`ws:${workspace.id}`));
    ws.onmessage = () => load().catch(() => {});
    return () => ws.close();
  }, [workspace?.id, statusTab, severity, serviceId, teamId, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    try {
      const res = await api.post<{ id: number }>('/incidents', {
        title: newTitle.trim(),
        description: newDesc.trim(),
        severity: newSev,
        service_id: newSvc ? Number(newSvc) : null,
        application_id: newApp ? Number(newApp) : null,
        error_message: newErr.trim(),
        is_simulation: newSim,
      });
      setCreateOpen(false);
      navigate(`/incidents/${res.id}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-[#6d55bd]" /> Incidents
          </h1>
          <p className="text-xs text-gray-500">
            Track active, investigating, mitigated, and resolved incidents across services.
          </p>
        </div>
        {role !== 'viewer' && (
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6d55bd] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4a3e8a]"
          >
            <Plus className="h-3.5 w-3.5" /> Create Incident
          </button>
        )}
      </div>

      {/* Horizontal Status Tabs */}
      <nav aria-label="Incident statuses" className="border-b border-gray-200 flex flex-wrap gap-1">
        {[
          { id: 'all', label: 'All Incidents' },
          { id: 'open', label: 'Active' },
          { id: 'investigating', label: 'Investigating' },
          { id: 'mitigated', label: 'Mitigated' },
          { id: 'resolved', label: 'Resolved' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setStatusTab(t.id)}
            className={`border-b-2 px-3.5 py-2.5 text-xs font-medium ${
              statusTab === t.id ? 'border-[#6d55bd] text-[#4a3e8a]' : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search incidents..."
            className="w-60 rounded-lg border border-gray-200 py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
        <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs">
          <option value="all">All Severities</option>
          <option value="SEV0">SEV0</option>
          <option value="SEV1">SEV1</option>
          <option value="SEV2">SEV2</option>
          <option value="SEV3">SEV3</option>
        </select>
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs">
          <option value="">All Services</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs">
          <option value="">All Teams</option>
          {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>

      {incidents.length === 0 ? (
        <EmptyState
          title="No incidents found"
          description="Create an incident manually or ingest real monitoring errors from Sentry or OpenTelemetry."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-gray-50 text-gray-600">
              <tr>
                <th className="p-3 font-medium">ID</th>
                <th className="p-3 font-medium">Title</th>
                <th className="p-3 font-medium">Severity</th>
                <th className="p-3 font-medium">Status</th>
                <th className="p-3 font-medium">Service</th>
                <th className="p-3 font-medium">Commander</th>
                <th className="p-3 font-medium">Duration</th>
                <th className="p-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {incidents.map((i) => (
                <tr key={i.id} className="hover:bg-gray-50/70">
                  <td className="p-3 font-mono font-semibold">
                    <Link to={`/incidents/${i.id}`} className="text-[#6d55bd] hover:underline">{i.incident_key}</Link>
                  </td>
                  <td className="p-3 font-medium text-gray-900">
                    <Link to={`/incidents/${i.id}`} className="hover:underline">{i.title}</Link>
                    {i.is_simulation && (
                      <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">SIM</span>
                    )}
                  </td>
                  <td className="p-3"><SeverityBadge severity={i.severity} /></td>
                  <td className="p-3"><StatusBadge status={i.status} /></td>
                  <td className="p-3 text-gray-600">{i.service_name || '—'}</td>
                  <td className="p-3 text-gray-600">{i.commander_name || 'Unassigned'}</td>
                  <td className="p-3 font-mono text-gray-600 inline-flex items-center gap-1">
                    <Clock className="h-3 w-3 text-gray-400" /> {i.duration_minutes}m
                  </td>
                  <td className="p-3 font-mono text-gray-500">{new Date(i.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-6 shadow-xl">
            <h2 className="text-base font-semibold text-gray-900">Create Incident</h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-3">
              <input type="text" required value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Incident title..." className="w-full rounded-lg border px-3 py-2 text-sm" />
              <div className="grid grid-cols-3 gap-2">
                <select value={newSev} onChange={(e) => setNewSev(e.target.value)} className="rounded-lg border px-3 py-2 text-sm">
                  <option value="SEV0">SEV0</option>
                  <option value="SEV1">SEV1</option>
                  <option value="SEV2">SEV2</option>
                  <option value="SEV3">SEV3</option>
                </select>
                <select
                  value={newSvc}
                  onChange={(e) => {
                    setNewSvc(e.target.value);
                    const matched = services.find((s) => String(s.id) === e.target.value);
                    if (matched?.application_id) setNewApp(String(matched.application_id));
                  }}
                  className="rounded-lg border px-3 py-2 text-sm"
                >
                  <option value="">Unassigned Service</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <select value={newApp} onChange={(e) => setNewApp(e.target.value)} className="rounded-lg border px-3 py-2 text-sm">
                  <option value="">Unassigned App</option>
                  {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              </div>
              <input type="text" value={newErr} onChange={(e) => setNewErr(e.target.value)} placeholder="Error message (optional)" className="w-full rounded-lg border px-3 py-2 text-sm" />
              <textarea rows={3} value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Description..." className="w-full rounded-lg border px-3 py-2 text-sm" />
              <label className="flex items-center gap-2 text-xs text-gray-700">
                <input type="checkbox" checked={newSim} onChange={(e) => setNewSim(e.target.checked)} />
                Simulation / Controlled Test Incident (kept separate from production memories &amp; metrics)
              </label>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg px-4 py-2 text-xs text-gray-600 hover:bg-gray-100">Cancel</button>
                <button type="submit" disabled={creating} className="rounded-lg bg-[#6d55bd] px-4 py-2 text-xs font-semibold text-white">
                  {creating ? 'Creating...' : 'Create Incident'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
