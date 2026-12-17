import React, { useEffect, useState } from 'react';
import { PhoneCall, Calendar as CalIcon, ChevronLeft, ChevronRight, Download, Plus, Trash2 } from 'lucide-react';
import { api, apiUrl, getStoredToken, getStoredWorkspaceId } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState } from '../components/StatusBadge';

type OnCallTab = 'schedules' | 'shifts' | 'policies' | 'readiness' | 'pay';

interface ScheduleRow {
  id: number;
  name: string;
  team_name: string | null;
  timezone: string;
  rotation_type: string;
  current_responder: { id: number; name: string; email: string } | null;
  next_responder: { id: number; name: string; email: string } | null;
  status: string;
  escalation_policies: Array<{ id: number; name: string }>;
}

interface CalBlock {
  id: string;
  schedule_id: number;
  schedule_name: string;
  user_name: string;
  starts_at: string;
  ends_at: string;
  is_override: boolean;
}

export const OnCallPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const [tab, setTab] = useState<OnCallTab>('schedules');
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<Array<{ id: number; name: string; email: string }>>([]);
  const [teams, setTeams] = useState<Array<{ id: number; name: string }>>([]);

  // Calendar controls
  const [viewMode, setViewMode] = useState<'week' | 'month'>('month');
  const [cursorDate, setCursorDate] = useState(() => new Date());
  const [calBlocks, setCalBlocks] = useState<CalBlock[]>([]);
  const [holidays, setHolidays] = useState<Array<{ id: number; name: string; date_str: string }>>([]);

  // Create Schedule form
  const [schedName, setSchedName] = useState('');
  const [schedTeamId, setSchedTeamId] = useState('');
  const [schedTz, setSchedTz] = useState('UTC');
  const [schedRot, setSchedRot] = useState('weekly');
  const [schedResponders, setSchedResponders] = useState<number[]>([]);

  // Shifts, Policies, Readiness, Pay
  const [shifts, setShifts] = useState<Array<{ id: number; schedule_id: number; user_id: number; starts_at: string; ends_at: string; is_override: boolean }>>([]);
  const [policies, setPolicies] = useState<Array<{ id: number; name: string; steps: Array<Record<string, unknown>> }>>([]);
  const [readiness, setReadiness] = useState<{ total_schedules: number; fully_covered: number; coverage_percentage: number; gaps: Array<{ schedule_name: string; issues: string[] }> } | null>(null);
  const [payReport, setPayReport] = useState<{ configured: boolean; currency?: string; message?: string; entries: Array<{ user_name: string; weekday_hours: number; weekend_hours: number; holiday_hours: number; total_pay: number }> } | null>(null);

  // Pay Rule form
  const [ruleName, setRuleName] = useState('');
  const [wkRate, setWkRate] = useState('30');
  const [weRate, setWeRate] = useState('45');

  // Policy form
  const [polName, setPolName] = useState('');
  const [polSchedId, setPolSchedId] = useState('');
  const [polDelay, setPolDelay] = useState('5');
  const [callHistory, setCallHistory] = useState<Array<{
    id: number;
    incident_id: number | null;
    incident_key: string | null;
    responder_name: string;
    twilio_call_sid: string | null;
    to_number_masked: string;
    call_status: string;
    call_duration_seconds: number | null;
    acknowledged: boolean;
    escalation_reason: string;
    error_detail: string;
    initiated_at: string;
  }>>([]);
  const [escalationJobs, setEscalationJobs] = useState<Array<{
    id: number;
    incident_id: number;
    incident_key: string | null;
    policy_id: number;
    current_step_order: number;
    status: string;
    next_run_at: string | null;
    last_error: string;
  }>>([]);

  // Holiday form
  const [holName, setHolName] = useState('');
  const [holDate, setHolDate] = useState('');

  const getRange = () => {
    const y = cursorDate.getFullYear();
    const m = cursorDate.getMonth();
    if (viewMode === 'month') {
      return {
        start: new Date(Date.UTC(y, m, 1, 0, 0, 0)),
        end: new Date(Date.UTC(y, m + 1, 0, 23, 59, 59)),
      };
    }
    const day = cursorDate.getDay();
    const s = new Date(cursorDate);
    s.setDate(cursorDate.getDate() - day);
    s.setHours(0, 0, 0, 0);
    const e = new Date(s);
    e.setDate(s.getDate() + 6);
    e.setHours(23, 59, 59, 999);
    return { start: s, end: e };
  };

  const loadData = async () => {
    const { start, end } = getRange();
    const [sc, us, tm] = await Promise.all([
      api.get<ScheduleRow[]>(`/oncall/schedules?search=${encodeURIComponent(search)}`),
      api.get<Array<{ id: number; name: string; email: string }>>('/catalogs/users'),
      api.get<Array<{ id: number; name: string }>>('/catalogs/teams'),
    ]);
    setSchedules(sc);
    setUsers(us);
    setTeams(tm);

    if (tab === 'schedules') {
      const cal = await api.get<{ blocks: CalBlock[]; holidays: Array<{ id: number; name: string; date_str: string }> }>(
        `/oncall/calendar?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`
      );
      setCalBlocks(cal.blocks);
      setHolidays(cal.holidays);
    } else if (tab === 'shifts') {
      setShifts(await api.get('/oncall/shifts'));
    } else if (tab === 'policies') {
      const [pols, callRes] = await Promise.all([
        api.get('/oncall/escalation-policies'),
        api.get<{ calls: typeof callHistory; escalation_jobs: typeof escalationJobs }>('/oncall/calls'),
      ]);
      setPolicies(pols as typeof policies);
      setCallHistory(callRes.calls || []);
      setEscalationJobs(callRes.escalation_jobs || []);
    } else if (tab === 'readiness') {
      setReadiness(await api.get('/oncall/readiness'));
    } else if (tab === 'pay') {
      setPayReport(
        await api.get(`/oncall/pay-calculator?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`)
      );
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, [tab, search, viewMode, cursorDate, workspace?.id]);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!schedName.trim()) return;
    await api.post('/oncall/schedules', {
      name: schedName.trim(),
      team_id: schedTeamId ? Number(schedTeamId) : null,
      timezone: schedTz,
      rotation_type: schedRot,
      rotation_interval_hours: schedRot === 'daily' ? 24 : 168,
      responder_ids: schedResponders,
    });
    setSchedName('');
    setSchedResponders([]);
    await loadData();
  };

  const stepCalendar = (dir: -1 | 1) => {
    const next = new Date(cursorDate);
    if (viewMode === 'month') next.setMonth(next.getMonth() + dir);
    else next.setDate(next.getDate() + dir * 7);
    setCursorDate(next);
  };

  const { start, end } = getRange();
  const daysList: Date[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    daysList.push(new Date(d));
  }

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <PhoneCall className="h-5 w-5 text-[#6d55bd]" /> On-Call
          </h1>
          <p className="text-xs text-gray-500">
            Configure schedules, shifts, escalation policies, coverage readiness, and shift compensation.
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            const url = apiUrl(`/oncall/calendar/export.ics?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`);
            const headers: Record<string, string> = {};
            const tok = getStoredToken();
            const ws = getStoredWorkspaceId();
            if (tok) headers['Authorization'] = `Bearer ${tok}`;
            if (ws) headers['X-Workspace-Id'] = ws;
            const res = await fetch(url, { headers, credentials: 'include' });
            if (!res.ok) return;
            const blob = await res.blob();
            const href = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = href;
            a.download = 'recallops-oncall-schedule.ics';
            a.click();
            URL.revokeObjectURL(href);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
        >
          <Download className="h-3.5 w-3.5" /> Export Schedule (.ics)
        </button>
      </div>

      <nav aria-label="On-Call sections" className="border-b border-gray-200 flex flex-wrap gap-1">
        {([
          { id: 'schedules', label: 'Schedules' },
          { id: 'shifts', label: 'Shifts' },
          { id: 'policies', label: 'Escalation Policies' },
          { id: 'readiness', label: 'Readiness Report' },
          { id: 'pay', label: 'Pay Calculator' },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`border-b-2 px-3.5 py-2.5 text-xs font-medium ${
              tab === t.id ? 'border-[#6d55bd] text-[#4a3e8a]' : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {/* TAB 1: SCHEDULES + FUNCTIONAL CALENDAR */}
      {tab === 'schedules' && (
        <div className="space-y-6">
          {/* Create Schedule Form */}
          {role === 'admin' && (
            <form onSubmit={handleCreateSchedule} className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-3">
              <div className="text-xs font-semibold text-gray-900">Create On-Call Schedule</div>
              <div className="grid gap-3 sm:grid-cols-4">
                <input type="text" required value={schedName} onChange={(e) => setSchedName(e.target.value)} placeholder="Schedule name..." className="rounded-lg border bg-white px-3 py-1.5 text-xs" />
                <select value={schedTeamId} onChange={(e) => setSchedTeamId(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5 text-xs">
                  <option value="">All Teams</option>
                  {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                <select value={schedRot} onChange={(e) => setSchedRot(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5 text-xs">
                  <option value="weekly">Weekly rotation</option>
                  <option value="daily">Daily rotation</option>
                </select>
                <input type="text" value={schedTz} onChange={(e) => setSchedTz(e.target.value)} placeholder="Timezone (UTC)" className="rounded-lg border bg-white px-3 py-1.5 text-xs" />
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-gray-500">Responders:</span>
                {users.map((u) => (
                  <label key={u.id} className="inline-flex items-center gap-1 rounded border bg-white px-2 py-1">
                    <input
                      type="checkbox"
                      checked={schedResponders.includes(u.id)}
                      onChange={() =>
                        setSchedResponders((prev) => (prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]))
                      }
                    />
                    {u.name}
                  </label>
                ))}
                <button type="submit" className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">
                  <Plus className="h-3.5 w-3.5" /> Create Schedule
                </button>
              </div>
            </form>
          )}

          {/* Schedules Table */}
          <div className="flex items-center justify-between">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search schedules..." className="w-60 rounded-lg border border-gray-200 px-3 py-1.5 text-xs" />
          </div>

          {schedules.length === 0 ? (
            <EmptyState title="No on-call schedules" description="Create a schedule above to start tracking active and upcoming responders." />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-gray-50 text-gray-600">
                  <tr>
                    <th className="p-3 font-medium">Schedule</th>
                    <th className="p-3 font-medium">Team</th>
                    <th className="p-3 font-medium">Currently On-Call</th>
                    <th className="p-3 font-medium">Next On-Call</th>
                    <th className="p-3 font-medium">Timezone</th>
                    <th className="p-3 font-medium">Policies</th>
                    <th className="p-3 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {schedules.map((sc) => (
                    <tr key={sc.id}>
                      <td className="p-3 font-semibold text-gray-900">{sc.name}</td>
                      <td className="p-3 text-gray-600">{sc.team_name || '—'}</td>
                      <td className="p-3 font-medium text-[#6d55bd]">{sc.current_responder?.name || 'Unassigned'}</td>
                      <td className="p-3 text-gray-600">{sc.next_responder?.name || '—'}</td>
                      <td className="p-3 font-mono text-gray-500">{sc.timezone}</td>
                      <td className="p-3">{sc.escalation_policies.map((p) => p.name).join(', ') || 'None'}</td>
                      <td className="p-3">
                        {role === 'admin' && (
                          <button type="button" onClick={() => api.del(`/oncall/schedules/${sc.id}`).then(loadData)} className="text-red-600 hover:underline">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Dynamic Weekly / Monthly Calendar */}
          <div className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <CalIcon className="h-4 w-4 text-[#6d55bd]" />
                <h2 className="text-sm font-semibold text-gray-900">
                  {cursorDate.toLocaleString('en', { month: 'long', year: 'numeric' })}
                </h2>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <button type="button" onClick={() => stepCalendar(-1)} className="rounded border p-1.5 hover:bg-gray-50" aria-label="Previous"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => setCursorDate(new Date())} className="rounded border px-2.5 py-1 hover:bg-gray-50">Today</button>
                <button type="button" onClick={() => stepCalendar(1)} className="rounded border p-1.5 hover:bg-gray-50" aria-label="Next"><ChevronRight className="h-3.5 w-3.5" /></button>
                <select value={viewMode} onChange={(e) => setViewMode(e.target.value as 'week' | 'month')} className="rounded border px-2 py-1">
                  <option value="month">Monthly</option>
                  <option value="week">Weekly</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-2 text-xs">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                <div key={d} className="text-center font-semibold text-gray-400 pb-1">{d}</div>
              ))}
              {daysList.map((day) => {
                const isoDay = day.toISOString().slice(0, 10);
                const dayBlocks = calBlocks.filter((b) => b.starts_at.slice(0, 10) <= isoDay && b.ends_at.slice(0, 10) >= isoDay);
                const hol = holidays.find((h) => h.date_str === isoDay);
                return (
                  <div key={isoDay} className="min-h-20 rounded-lg border border-gray-100 bg-gray-50/40 p-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono text-gray-500">
                      <span>{day.getDate()}</span>
                      {hol && <span className="rounded bg-amber-100 px-1 text-[9px] text-amber-800">{hol.name}</span>}
                    </div>
                    <div className="mt-1 space-y-1">
                      {dayBlocks.slice(0, 3).map((b) => (
                        <div key={b.id} className={`truncate rounded px-1.5 py-0.5 text-[10px] font-medium ${b.is_override ? 'bg-amber-100 text-amber-900' : 'bg-[#ebe5ff] text-[#4a3e8a]'}`}>
                          {b.user_name}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Holiday Calendar Config */}
            {role === 'admin' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!holName.trim() || !holDate) return;
                  await api.post('/oncall/holidays', { name: holName, date_str: holDate });
                  setHolName('');
                  setHolDate('');
                  loadData();
                }}
                className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs"
              >
                <span className="text-gray-500 font-medium">Add Holiday:</span>
                <input type="text" value={holName} onChange={(e) => setHolName(e.target.value)} placeholder="Holiday name" className="rounded border px-2.5 py-1" required />
                <input type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} className="rounded border px-2.5 py-1" required />
                <button type="submit" className="rounded bg-[#6d55bd] px-3 py-1 font-semibold text-white">Save</button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SHIFTS */}
      {tab === 'shifts' && (
        <div className="space-y-3">
          {shifts.length === 0 ? (
            <EmptyState title="No explicit shift overrides" description="Schedule rotation shifts are automatically computed from schedule rules." />
          ) : (
            shifts.map((sh) => (
              <div key={sh.id} className="rounded-xl border border-gray-200 p-3.5 text-xs flex justify-between">
                <span>Schedule #{sh.schedule_id} · User #{sh.user_id} {sh.is_override ? '(Override)' : ''}</span>
                <span className="font-mono text-gray-500">{new Date(sh.starts_at).toLocaleString()} → {new Date(sh.ends_at).toLocaleString()}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: ESCALATION POLICIES */}
      {tab === 'policies' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!polName.trim()) return;
                await api.post('/oncall/escalation-policies', {
                  name: polName,
                  steps: [
                    {
                      order: 1,
                      delay_minutes: Number(polDelay) || 5,
                      target_type: polSchedId ? 'schedule' : 'user',
                      target_id: polSchedId ? Number(polSchedId) : users[0]?.id,
                      channels: ['in_app'],
                    },
                  ],
                });
                setPolName('');
                loadData();
              }}
              className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs"
            >
              <input type="text" required value={polName} onChange={(e) => setPolName(e.target.value)} placeholder="Escalation policy name..." className="rounded-lg border bg-white px-3 py-1.5" />
              <select value={polSchedId} onChange={(e) => setPolSchedId(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
                <option value="">Target primary user</option>
                {schedules.map((s) => <option key={s.id} value={s.id}>Schedule: {s.name}</option>)}
              </select>
              <input type="number" value={polDelay} onChange={(e) => setPolDelay(e.target.value)} placeholder="Delay (min)" className="w-28 rounded-lg border bg-white px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Create Policy</button>
            </form>
          )}
          {policies.map((p) => (
            <div key={p.id} className="rounded-xl border border-gray-200 p-4 text-xs">
              <div className="font-semibold text-gray-900">{p.name}</div>
              <div className="mt-1 text-gray-500">{p.steps.length} escalation step(s) configured</div>
            </div>
          ))}

          {/* Persistent Escalation Jobs & Twilio Call History */}
          <div className="grid gap-4 lg:grid-cols-2 pt-2">
            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2.5 text-xs">
              <div className="font-semibold text-gray-900">On-Call Voice Calls (Twilio)</div>
              {callHistory.length === 0 ? (
                <div className="text-gray-400">No outgoing voice calls recorded yet.</div>
              ) : (
                <div className="space-y-2">
                  {callHistory.slice(0, 12).map((c) => (
                    <div key={c.id} className="rounded-lg border border-gray-100 bg-gray-50 p-2.5 space-y-0.5">
                      <div className="flex items-center justify-between font-medium">
                        <span>{c.incident_key || `Alert #${c.id}`} · {c.responder_name} ({c.to_number_masked})</span>
                        <span className={`rounded px-1.5 py-0.5 uppercase text-[10px] font-semibold ${c.acknowledged ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-700'}`}>
                          {c.call_status}{c.acknowledged ? ' · Acked' : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-gray-500">
                        {c.escalation_reason} · {new Date(c.initiated_at).toLocaleString()}
                        {c.call_duration_seconds !== null ? ` · ${c.call_duration_seconds}s` : ''}
                      </div>
                      {c.error_detail && <div className="text-[11px] text-red-600">{c.error_detail}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2.5 text-xs">
              <div className="font-semibold text-gray-900">Persistent Escalation Queue</div>
              {escalationJobs.length === 0 ? (
                <div className="text-gray-400">No escalation jobs scheduled yet.</div>
              ) : (
                <div className="space-y-2">
                  {escalationJobs.slice(0, 12).map((j) => (
                    <div key={j.id} className="flex items-center justify-between rounded-lg border border-gray-100 bg-gray-50 p-2.5">
                      <div>
                        <div className="font-medium text-gray-900">{j.incident_key || `Incident #${j.incident_id}`} · Step {j.current_step_order}</div>
                        <div className="text-[11px] text-gray-500">
                          {j.next_run_at ? `Next step: ${new Date(j.next_run_at).toLocaleString()}` : 'Completed / halted'}
                        </div>
                        {j.last_error && <div className="text-[11px] text-red-600">{j.last_error}</div>}
                      </div>
                      <span className="rounded border bg-white px-2 py-0.5 font-mono uppercase text-[10px]">{j.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: READINESS REPORT */}
      {tab === 'readiness' && readiness && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-200 p-4">
              <div className="text-xs text-gray-500">Total Schedules</div>
              <div className="mt-1 text-2xl font-semibold">{readiness.total_schedules}</div>
            </div>
            <div className="rounded-xl border border-gray-200 p-4">
              <div className="text-xs text-gray-500">Fully Covered</div>
              <div className="mt-1 text-2xl font-semibold text-emerald-700">{readiness.fully_covered}</div>
            </div>
            <div className="rounded-xl border border-gray-200 p-4">
              <div className="text-xs text-gray-500">Readiness Score</div>
              <div className="mt-1 text-2xl font-semibold text-[#6d55bd]">{readiness.coverage_percentage}%</div>
            </div>
          </div>
          {readiness.gaps.map((g, idx) => (
            <div key={idx} className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900">
              <strong>{g.schedule_name}:</strong> {g.issues.join(' · ')}
            </div>
          ))}
        </div>
      )}

      {/* TAB 5: PAY CALCULATOR */}
      {tab === 'pay' && (
        <div className="space-y-4">
          {role === 'admin' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!ruleName.trim()) return;
                await api.post('/oncall/pay-rules', {
                  name: ruleName,
                  weekday_hourly_rate: Number(wkRate) || 0,
                  weekend_hourly_rate: Number(weRate) || 0,
                });
                setRuleName('');
                loadData();
              }}
              className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs"
            >
              <input type="text" required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="Pay rule name..." className="rounded-lg border bg-white px-3 py-1.5" />
              <input type="number" step="0.01" value={wkRate} onChange={(e) => setWkRate(e.target.value)} placeholder="Weekday $/hr" className="w-32 rounded-lg border bg-white px-3 py-1.5" />
              <input type="number" step="0.01" value={weRate} onChange={(e) => setWeRate(e.target.value)} placeholder="Weekend $/hr" className="w-32 rounded-lg border bg-white px-3 py-1.5" />
              <button type="submit" className="rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Save Pay Rule</button>
            </form>
          )}

          {payReport && !payReport.configured ? (
            <EmptyState title="No Pay Rule configured" description={payReport.message || 'Add a Pay Rule above to calculate responder shift compensation.'} />
          ) : payReport ? (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-gray-50 text-gray-600">
                  <tr>
                    <th className="p-3">Responder</th>
                    <th className="p-3">Weekday Hours</th>
                    <th className="p-3">Weekend Hours</th>
                    <th className="p-3">Holiday Hours</th>
                    <th className="p-3">Calculated Pay ({payReport.currency})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {payReport.entries.map((e, i) => (
                    <tr key={i}>
                      <td className="p-3 font-medium">{e.user_name}</td>
                      <td className="p-3 font-mono">{e.weekday_hours}h</td>
                      <td className="p-3 font-mono">{e.weekend_hours}h</td>
                      <td className="p-3 font-mono">{e.holiday_hours}h</td>
                      <td className="p-3 font-mono font-semibold text-[#6d55bd]">{payReport.currency} {e.total_pay}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
};
