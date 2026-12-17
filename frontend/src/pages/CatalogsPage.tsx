import React, { useEffect, useState } from 'react';
import { BookOpen, Plus, Trash2, Search, RefreshCw, CheckCircle2, AlertCircle } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState } from '../components/StatusBadge';

type CatalogTab = 'applications' | 'services' | 'teams' | 'users' | 'environments' | 'runbooks';

interface AppRow {
  id: number;
  name: string;
  slug: string;
  environment: string;
  hindsight_bank_id: string;
  hindsight_provision_status: string;
  hindsight_provision_error: string;
}

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: string;
  timezone: string;
  mobile_number?: string | null;
  phone_notifications_enabled?: boolean;
  phone_consent?: boolean;
  availability_status?: string;
}

interface RunbookRow {
  id: number;
  code: string;
  version?: string;
  title: string;
  application_id?: number | null;
  application_name?: string | null;
  service_id?: number | null;
  service_name?: string | null;
  description?: string;
  prerequisites?: string[];
  troubleshooting_steps?: string[];
  steps: string[];
  verification_steps?: string[];
  rollback_steps?: string[];
  success_count: number;
  failure_count: number;
  total_runs?: number;
  effectiveness_pct?: number | null;
}

export const CatalogsPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const [tab, setTab] = useState<CatalogTab>('services');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [provisioningId, setProvisioningId] = useState<number | null>(null);

  const [apps, setApps] = useState<AppRow[]>([]);
  const [services, setServices] = useState<Array<{ id: number; name: string; slug: string; application_id: number | null; application_name: string | null; environment: string; team_name: string | null; health_endpoint: string; dependencies: string[] }>>([]);
  const [teams, setTeams] = useState<Array<{ id: number; name: string; slack_channel: string }>>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [envs, setEnvs] = useState<Array<{ id: number; name: string; is_production: boolean }>>([]);
  const [runbooks, setRunbooks] = useState<RunbookRow[]>([]);
  const [editingRb, setEditingRb] = useState<RunbookRow | null>(null);
  const [rbAppId, setRbAppId] = useState('');
  const [rbSvcId, setRbSvcId] = useState('');
  const [rbVer, setRbVer] = useState('1.0');
  const [rbPrereq, setRbPrereq] = useState('');
  const [rbTrouble, setRbTrouble] = useState('');
  const [rbVerify, setRbVerify] = useState('');
  const [rbRollback, setRbRollback] = useState('');
  const [expandedRbId, setExpandedRbId] = useState<number | null>(null);
  const [editingResponder, setEditingResponder] = useState<UserRow | null>(null);

  // Shared inline create fields
  const [f1, setF1] = useState('');
  const [f2, setF2] = useState('');
  const [f3, setF3] = useState('');
  const [f4, setF4] = useState('');

  const loadAll = async () => {
    const [a, s, t, u, e, r] = await Promise.all([
      api.get<AppRow[]>('/catalogs/applications?verify=true'),
      api.get<typeof services>('/catalogs/services'),
      api.get<typeof teams>('/catalogs/teams'),
      api.get<typeof users>('/catalogs/users'),
      api.get<typeof envs>('/catalogs/environments'),
      api.get<typeof runbooks>('/catalogs/runbooks'),
    ]);
    setApps(a);
    setServices(s);
    setTeams(t);
    setUsers(u);
    setEnvs(e);
    setRunbooks(r);
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, [workspace?.id]);

  const resetForm = () => {
    setF1('');
    setF2('');
    setF3('');
    setF4('');
    setRbAppId('');
    setRbSvcId('');
    setRbVer('1.0');
    setRbPrereq('');
    setRbTrouble('');
    setRbVerify('');
    setRbRollback('');
  };

  const q = search.trim().toLowerCase();

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-[#6d55bd]" /> Catalogs
          </h1>
          <p className="text-xs text-gray-500">
            Manage Applications (isolated Hindsight banks), Services, Dependencies, Teams, Users, Environments, and Runbooks.
          </p>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-gray-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search catalog..."
            className="w-56 rounded-lg border border-gray-200 py-1.5 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      <nav aria-label="Catalog tabs" className="border-b border-gray-200 flex flex-wrap gap-1">
        {([
          { id: 'services', label: `Services (${services.length})` },
          { id: 'applications', label: `Applications (${apps.length})` },
          { id: 'teams', label: `Teams (${teams.length})` },
          { id: 'users', label: `Users (${users.length})` },
          { id: 'environments', label: `Environments (${envs.length})` },
          { id: 'runbooks', label: `Runbooks (${runbooks.length})` },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => { setTab(t.id); resetForm(); }}
            className={`border-b-2 px-3.5 py-2.5 text-xs font-medium ${
              tab === t.id ? 'border-[#6d55bd] text-[#4a3e8a]' : 'border-transparent text-gray-500'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* APPLICATIONS */}
      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 flex justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="underline">Dismiss</button>
        </div>
      )}
      {tab === 'applications' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErrorMsg(null);
                try {
                  await api.post('/catalogs/applications', { name: f1, environment: f2 || 'production', repo_url: f3 });
                  resetForm();
                  await loadAll();
                } catch (err) {
                  setErrorMsg(err instanceof Error ? err.message : 'Failed to register application');
                }
              }}
              className="flex flex-wrap gap-2 rounded-xl border bg-gray-50 p-4 text-xs"
            >
              <input required value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Application name (e.g. Astronomy Shop)" className="rounded-lg border bg-white px-3 py-1.5" />
              <input value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Environment (production)" className="rounded-lg border bg-white px-3 py-1.5" />
              <input value={f3} onChange={(e) => setF3(e.target.value)} placeholder="Repository URL" className="flex-1 rounded-lg border bg-white px-3 py-1.5" />
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white"><Plus className="h-3.5 w-3.5" /> Add App</button>
            </form>
          )}
          {apps.filter((a) => !q || a.name.toLowerCase().includes(q)).map((a) => {
            const ok = a.hindsight_provision_status === 'provisioned';
            return (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 p-4 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-gray-900">{a.name}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                      {ok ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                      {a.hindsight_provision_status}
                    </span>
                  </div>
                  <div className="text-gray-500 mt-0.5 font-mono">Hindsight Bank: {a.hindsight_bank_id} · {a.environment}</div>
                  {a.hindsight_provision_error && (
                    <div className="mt-1 text-[11px] text-red-600">{a.hindsight_provision_error}</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {role !== 'viewer' && (
                    <button
                      type="button"
                      disabled={provisioningId === a.id}
                      onClick={async () => {
                        setErrorMsg(null);
                        setProvisioningId(a.id);
                        try {
                          await api.post(`/catalogs/applications/${a.id}/provision-bank`);
                          await loadAll();
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Bank provisioning failed');
                        } finally {
                          setProvisioningId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3 w-3 ${provisioningId === a.id ? 'animate-spin' : ''}`} />
                      {ok ? 'Verify Bank' : 'Provision Bank'}
                    </button>
                  )}
                  {role === 'admin' && <button type="button" onClick={() => api.del(`/catalogs/applications/${a.id}`).then(loadAll)} className="text-red-600"><Trash2 className="h-4 w-4" /></button>}
                </div>
              </div>
            );
          })}
          {apps.length === 0 && <EmptyState title="No applications" description="Register an application to create its isolated Vectorize Hindsight memory bank." />}
        </div>
      )}

      {/* SERVICES */}
      {tab === 'services' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/catalogs/services', {
                  name: f1,
                  application_id: f2 ? Number(f2) : null,
                  team_id: f3 ? Number(f3) : null,
                  health_endpoint: f4,
                  environment: 'production',
                });
                resetForm();
                loadAll();
              }}
              className="grid gap-2 sm:grid-cols-5 rounded-xl border bg-gray-50 p-4 text-xs"
            >
              <input required value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Service name..." className="rounded-lg border bg-white px-3 py-1.5" />
              <select value={f2} onChange={(e) => setF2(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
                <option value="">Application...</option>
                {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              <select value={f3} onChange={(e) => setF3(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
                <option value="">Owning Team...</option>
                {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <input value={f4} onChange={(e) => setF4(e.target.value)} placeholder="Health URL (http://...)" className="rounded-lg border bg-white px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Add Service</button>
            </form>
          )}
          {services.filter((s) => !q || s.name.toLowerCase().includes(q)).map((s) => (
            <div key={s.id} className="flex items-center justify-between rounded-xl border border-gray-200 p-4 text-xs">
              <div>
                <div className="font-semibold text-gray-900">{s.name} <span className="font-mono text-gray-400">({s.slug})</span></div>
                <div className="text-gray-500 mt-0.5">Application: {s.application_name || 'Unassigned'} · Team: {s.team_name || 'Unassigned'} · Health: {s.health_endpoint || 'None'} · Deps: {s.dependencies.join(', ') || 'None'}</div>
              </div>
              <div className="flex items-center gap-2">
                {role === 'admin' && apps.length > 0 && (
                  <select
                    aria-label={`Link application for ${s.name}`}
                    value={s.application_id || ''}
                    onChange={async (e) => {
                      await api.put(`/catalogs/services/${s.id}`, {
                        name: s.name,
                        application_id: e.target.value ? Number(e.target.value) : null,
                        environment: s.environment,
                        health_endpoint: s.health_endpoint,
                        dependencies: s.dependencies,
                      });
                      await loadAll();
                    }}
                    className="rounded border border-gray-200 bg-white px-2 py-1 text-[11px]"
                  >
                    <option value="">No Application</option>
                    {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                )}
                {role === 'admin' && <button type="button" onClick={() => api.del(`/catalogs/services/${s.id}`).then(loadAll)} className="text-red-600"><Trash2 className="h-4 w-4" /></button>}
              </div>
            </div>
          ))}
          {services.length === 0 && <EmptyState title="No services registered" description="Register services to enable health monitoring, alert routing, and incident mapping." />}
        </div>
      )}

      {/* TEAMS */}
      {tab === 'teams' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/catalogs/teams', { name: f1, slack_channel: f2 });
                resetForm();
                loadAll();
              }}
              className="flex flex-wrap gap-2 rounded-xl border bg-gray-50 p-4 text-xs"
            >
              <input required value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Team name..." className="rounded-lg border bg-white px-3 py-1.5" />
              <input value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Team channel / alias (optional)" className="rounded-lg border bg-white px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Add Team</button>
            </form>
          )}
          {teams.filter((t) => !q || t.name.toLowerCase().includes(q)).map((t) => (
            <div key={t.id} className="flex items-center justify-between rounded-xl border border-gray-200 p-4 text-xs">
              <span><strong>{t.name}</strong> · {t.slack_channel || 'No channel'}</span>
              {role === 'admin' && <button type="button" onClick={() => api.del(`/catalogs/teams/${t.id}`).then(loadAll)} className="text-red-600"><Trash2 className="h-4 w-4" /></button>}
            </div>
          ))}
        </div>
      )}

      {/* USERS */}
      {tab === 'users' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/catalogs/users', { name: f1, email: f2, password: f3, role: f4 || 'responder' });
                resetForm();
                loadAll();
              }}
              className="grid gap-2 sm:grid-cols-5 rounded-xl border bg-gray-50 p-4 text-xs"
            >
              <input required value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Full name" className="rounded-lg border bg-white px-3 py-1.5" />
              <input required type="email" value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Email" className="rounded-lg border bg-white px-3 py-1.5" />
              <input required type="password" value={f3} onChange={(e) => setF3(e.target.value)} placeholder="Temp password" className="rounded-lg border bg-white px-3 py-1.5" />
              <select value={f4 || 'responder'} onChange={(e) => setF4(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
                <option value="admin">Admin</option>
                <option value="responder">Responder</option>
                <option value="viewer">Viewer</option>
              </select>
              <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Add Member</button>
            </form>
          )}
          {users.map((u) => (
            <div key={u.id} className="rounded-xl border border-gray-200 p-4 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>{u.name}</strong> · {u.email} ({u.timezone})
                  <span className="ml-2 text-gray-500">
                    {u.mobile_number ? `Mobile: ${u.mobile_number}` : 'No mobile'} · Calls: {u.phone_notifications_enabled ? 'Enabled' : 'Disabled'} · Availability: {u.availability_status || 'available'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#ebe5ff] px-2.5 py-0.5 font-semibold text-[#4a3e8a] capitalize">{u.role}</span>
                  <button
                    type="button"
                    onClick={() => setEditingResponder(editingResponder?.id === u.id ? null : { ...u })}
                    className="rounded border px-2 py-0.5 hover:bg-gray-50"
                  >
                    {editingResponder?.id === u.id ? 'Close' : 'Phone Settings'}
                  </button>
                </div>
              </div>
              {editingResponder?.id === u.id && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setErrorMsg(null);
                    try {
                      await api.put(`/catalogs/users/${u.id}/responder`, {
                        mobile_number: editingResponder.mobile_number || null,
                        phone_consent: Boolean(editingResponder.phone_consent),
                        phone_notifications_enabled: Boolean(editingResponder.phone_notifications_enabled),
                        availability_status: editingResponder.availability_status || 'available',
                      });
                      setEditingResponder(null);
                      await loadAll();
                    } catch (err) {
                      setErrorMsg(err instanceof Error ? err.message : 'Failed to update responder phone settings');
                    }
                  }}
                  className="grid gap-2 sm:grid-cols-4 border-t border-gray-100 pt-2.5 items-center"
                >
                  <input
                    type="text"
                    value={editingResponder.mobile_number || ''}
                    onChange={(e) => setEditingResponder({ ...editingResponder, mobile_number: e.target.value })}
                    placeholder="Mobile E.164 (+15551234567)"
                    className="rounded border bg-white px-2.5 py-1"
                  />
                  <select
                    value={editingResponder.availability_status || 'available'}
                    onChange={(e) => setEditingResponder({ ...editingResponder, availability_status: e.target.value })}
                    className="rounded border bg-white px-2.5 py-1"
                  >
                    <option value="available">Available</option>
                    <option value="busy">Busy</option>
                    <option value="offline">Offline</option>
                  </select>
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={Boolean(editingResponder.phone_consent)}
                        onChange={(e) => setEditingResponder({ ...editingResponder, phone_consent: e.target.checked })}
                      />
                      Consent
                    </label>
                    <label className="inline-flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={Boolean(editingResponder.phone_notifications_enabled)}
                        onChange={(e) => setEditingResponder({ ...editingResponder, phone_notifications_enabled: e.target.checked })}
                      />
                      Calls On
                    </label>
                  </div>
                  <button type="submit" className="rounded bg-[#6d55bd] px-3 py-1 font-semibold text-white">Save Responder</button>
                </form>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ENVIRONMENTS */}
      {tab === 'environments' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await api.post('/catalogs/environments', { name: f1, is_production: f2 !== 'false' });
                resetForm();
                loadAll();
              }}
              className="flex gap-2 rounded-xl border bg-gray-50 p-4 text-xs"
            >
              <input required value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Environment name (production, staging)" className="rounded-lg border bg-white px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Add Environment</button>
            </form>
          )}
          {envs.map((e) => (
            <div key={e.id} className="rounded-xl border border-gray-200 p-4 text-xs flex justify-between">
              <strong>{e.name}</strong>
              <span className="text-gray-500">{e.is_production ? 'Production' : 'Non-Production'}</span>
            </div>
          ))}
        </div>
      )}

      {/* RUNBOOKS */}
      {tab === 'runbooks' && (
        <div className="space-y-4">
          {role !== 'viewer' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setErrorMsg(null);
                const body = {
                  code: f1,
                  version: rbVer || '1.0',
                  title: f2,
                  description: f3,
                  application_id: rbAppId ? Number(rbAppId) : null,
                  service_id: rbSvcId ? Number(rbSvcId) : null,
                  prerequisites: rbPrereq.split('\n').filter(Boolean),
                  troubleshooting_steps: rbTrouble.split('\n').filter(Boolean),
                  steps: f4.split('\n').filter(Boolean),
                  verification_steps: rbVerify.split('\n').filter(Boolean),
                  rollback_steps: rbRollback.split('\n').filter(Boolean),
                };
                if (editingRb) {
                  await api.put(`/catalogs/runbooks/${editingRb.id}`, body);
                  setEditingRb(null);
                } else {
                  await api.post('/catalogs/runbooks', body);
                }
                resetForm();
                loadAll();
              }}
              className="space-y-2 rounded-xl border bg-gray-50 p-4 text-xs"
            >
              <div className="font-semibold text-gray-800">{editingRb ? `Edit Runbook ${editingRb.code}` : 'Create Runbook'}</div>
              <div className="grid gap-2 sm:grid-cols-6">
                <input required value={f1} onChange={(e) => setF1(e.target.value)} placeholder="Code (e.g. RB-01)" className="rounded-lg border bg-white px-3 py-1.5" />
                <input value={rbVer} onChange={(e) => setRbVer(e.target.value)} placeholder="Version (1.0)" className="rounded-lg border bg-white px-3 py-1.5" />
                <input required value={f2} onChange={(e) => setF2(e.target.value)} placeholder="Runbook title" className="sm:col-span-2 rounded-lg border bg-white px-3 py-1.5" />
                <select value={rbAppId} onChange={(e) => setRbAppId(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
                  <option value="">Any Application</option>
                  {apps.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
                <select value={rbSvcId} onChange={(e) => setRbSvcId(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
                  <option value="">Any Service</option>
                  {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <input value={f3} onChange={(e) => setF3(e.target.value)} placeholder="Short description" className="w-full rounded-lg border bg-white px-3 py-1.5" />
              <div className="grid gap-2 sm:grid-cols-2">
                <textarea rows={2} value={rbPrereq} onChange={(e) => setRbPrereq(e.target.value)} placeholder="Prerequisites (one per line)" className="rounded-lg border bg-white p-2.5" />
                <textarea rows={2} value={rbTrouble} onChange={(e) => setRbTrouble(e.target.value)} placeholder="Troubleshooting steps (one per line)" className="rounded-lg border bg-white p-2.5" />
                <textarea rows={2} value={f4} onChange={(e) => setF4(e.target.value)} placeholder="Resolution steps (one per line)" className="rounded-lg border bg-white p-2.5" />
                <textarea rows={2} value={rbVerify} onChange={(e) => setRbVerify(e.target.value)} placeholder="Verification steps (one per line)" className="rounded-lg border bg-white p-2.5" />
              </div>
              <textarea rows={2} value={rbRollback} onChange={(e) => setRbRollback(e.target.value)} placeholder="Rollback instructions (one per line)" className="w-full rounded-lg border bg-white p-2.5" />
              <div className="flex gap-2">
                <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">
                  {editingRb ? 'Update Runbook' : 'Save Runbook'}
                </button>
                {editingRb && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRb(null);
                      resetForm();
                    }}
                    className="rounded-lg border px-3 py-1.5 text-gray-600"
                  >
                    Cancel Edit
                  </button>
                )}
              </div>
            </form>
          )}
          {runbooks.filter((r) => !q || r.title.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)).map((rb) => {
            const exp = expandedRbId === rb.id;
            const total = rb.total_runs ?? (rb.success_count + rb.failure_count);
            return (
              <div key={rb.id} className="rounded-xl border border-gray-200 p-4 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-gray-900">
                      <span className="font-mono text-[#6d55bd]">{rb.code}</span>
                      {rb.version ? <span className="ml-1 font-mono text-[10px] text-gray-400">v{rb.version}</span> : null} · {rb.title}
                    </div>
                    <div className="text-gray-500 mt-0.5">
                      {rb.application_name ? `App: ${rb.application_name} · ` : ''}
                      {rb.service_name ? `Service: ${rb.service_name} · ` : ''}
                      {rb.steps.length} resolution step(s) · {rb.success_count} ok / {rb.failure_count} failed ({total} samples
                      {rb.effectiveness_pct !== null && rb.effectiveness_pct !== undefined ? ` · ${rb.effectiveness_pct}%` : ''})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => setExpandedRbId(exp ? null : rb.id)} className="rounded border px-2 py-1 hover:bg-gray-50">
                      {exp ? 'Hide' : 'View'}
                    </button>
                    {role !== 'viewer' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRb(rb);
                          setF1(rb.code);
                          setF2(rb.title);
                          setF3(rb.description || '');
                          setF4((rb.steps || []).join('\n'));
                          setRbVer(rb.version || '1.0');
                          setRbAppId(rb.application_id ? String(rb.application_id) : '');
                          setRbSvcId(rb.service_id ? String(rb.service_id) : '');
                          setRbPrereq((rb.prerequisites || []).join('\n'));
                          setRbTrouble((rb.troubleshooting_steps || []).join('\n'));
                          setRbVerify((rb.verification_steps || []).join('\n'));
                          setRbRollback((rb.rollback_steps || []).join('\n'));
                        }}
                        className="rounded border px-2 py-1 hover:bg-gray-50"
                      >
                        Edit
                      </button>
                    )}
                    {role === 'admin' && <button type="button" onClick={() => api.del(`/catalogs/runbooks/${rb.id}`).then(loadAll)} className="text-red-600"><Trash2 className="h-4 w-4" /></button>}
                  </div>
                </div>
                {exp && (
                  <div className="border-t border-gray-100 pt-2 grid gap-3 sm:grid-cols-2 text-gray-700">
                    {rb.description && <div className="sm:col-span-2 text-gray-600">{rb.description}</div>}
                    <div><strong>Prerequisites:</strong> {(rb.prerequisites || []).join(' • ') || 'None'}</div>
                    <div><strong>Troubleshooting:</strong> {(rb.troubleshooting_steps || []).join(' • ') || 'None'}</div>
                    <div><strong>Resolution Steps:</strong> {(rb.steps || []).join(' • ') || 'None'}</div>
                    <div><strong>Verification:</strong> {(rb.verification_steps || []).join(' • ') || 'None'}</div>
                    <div className="sm:col-span-2"><strong>Rollback Instructions:</strong> {(rb.rollback_steps || []).join(' • ') || 'None'}</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
