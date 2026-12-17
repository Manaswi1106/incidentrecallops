import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, ChevronDown, ChevronRight, CheckCircle2, Plus, Trash2, Sparkles } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState, SeverityBadge, StatusBadge } from '../components/StatusBadge';

interface RetroItem {
  id: number;
  incident_id: number;
  incident_key: string | null;
  incident_title: string;
  incident_severity: string | null;
  incident_status: string | null;
  incident_date: string;
  title: string;
  status: string;
  is_overdue: boolean;
  reviewer_name: string | null;
  due_date: string | null;
  summary: string;
  business_impact: string;
  technical_impact: string;
  root_cause: string;
  root_cause_status?: string;
  timeline_summary: string;
  successful_steps: string[];
  failed_steps: string[];
  runbooks_used: string[];
  what_went_well: string[];
  what_went_wrong: string[];
  lessons_learned: string;
  preventive_actions?: Array<{ title?: string; priority?: string; owner?: string }>;
  hindsight_retained: boolean;
  hindsight_memory_id: string | null;
  is_simulation?: boolean;
  verify_root_cause?: boolean;
}

interface FollowUpItem {
  id: number;
  title: string;
  description: string;
  incident_key: string | null;
  assigned_user_name: string | null;
  priority: string;
  status: string;
  is_overdue: boolean;
  due_date: string | null;
  completed_at: string | null;
}

export const PostIncidentPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const [tab, setTab] = useState<'retrospectives' | 'followups'>('retrospectives');
  const [summary, setSummary] = useState<{ overdue_count: number; incomplete_count: number; avg_completion_hours: number | null }>({
    overdue_count: 0,
    incomplete_count: 0,
    avg_completion_hours: null,
  });
  const [retros, setRetros] = useState<RetroItem[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [editingRetro, setEditingRetro] = useState<RetroItem | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Follow-ups
  const [tasks, setTasks] = useState<FollowUpItem[]>([]);
  const [users, setUsers] = useState<Array<{ id: number; name: string }>>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState('high');
  const [taskDue, setTaskDue] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');

  const load = async () => {
    const rRes = await api.get<{ summary: typeof summary; items: RetroItem[] }>(
      `/post-incident/retrospectives?search=${encodeURIComponent(search)}&status=${statusFilter}`
    );
    setSummary(rRes.summary);
    setRetros(rRes.items);
    const fRes = await api.get<FollowUpItem[]>('/post-incident/follow-ups');
    setTasks(fRes);
  };

  useEffect(() => {
    load().catch(() => {});
    api.get<Array<{ id: number; name: string }>>('/catalogs/users').then(setUsers).catch(() => {});
  }, [search, statusFilter, workspace?.id]);

  const handleApproveRetro = async (id: number) => {
    setFeedback(null);
    try {
      const res = await api.post<{ ok: boolean; already_retained?: boolean; hindsight_retain: { ok: boolean; status: string; error?: string; skipped?: boolean } }>(
        `/post-incident/retrospectives/${id}/approve`
      );
      if (res.already_retained || res.hindsight_retain?.skipped) {
        setFeedback('Retrospective already approved and retained in Vectorize Hindsight (duplicate retention skipped).');
      } else if (!res.hindsight_retain.ok) {
        setFeedback(`Retrospective approved, but Hindsight retain failed: ${res.hindsight_retain.error}`);
      } else {
        setFeedback('Retrospective approved and retained into Vectorize Hindsight!');
      }
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to approve retrospective.');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRetro) return;
    setFeedback(null);
    try {
      await api.put(`/post-incident/retrospectives/${editingRetro.id}`, {
        summary: editingRetro.summary,
        business_impact: editingRetro.business_impact,
        technical_impact: editingRetro.technical_impact,
        root_cause: editingRetro.root_cause,
        timeline_summary: editingRetro.timeline_summary,
        successful_steps: editingRetro.successful_steps,
        failed_steps: editingRetro.failed_steps,
        runbooks_used: editingRetro.runbooks_used,
        lessons_learned: editingRetro.lessons_learned,
        verify_root_cause: editingRetro.verify_root_cause,
        due_date: editingRetro.due_date,
      });
      setEditingRetro(null);
      setFeedback('Retrospective changes saved.');
      await load();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to save retrospective.');
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <FileText className="h-5 w-5 text-[#6d55bd]" /> Post-Incident
        </h1>
        <p className="text-xs text-gray-500">
          Review Groq-drafted retrospectives, approve lessons into Hindsight, and track follow-up tasks.
        </p>
      </div>

      <nav aria-label="Post-incident sections" className="border-b border-gray-200 flex gap-2">
        <button
          type="button"
          onClick={() => setTab('retrospectives')}
          className={`border-b-2 px-3.5 py-2.5 text-xs font-medium ${tab === 'retrospectives' ? 'border-[#6d55bd] text-[#4a3e8a]' : 'border-transparent text-gray-500'}`}
        >
          Retrospectives
        </button>
        <button
          type="button"
          onClick={() => setTab('followups')}
          className={`border-b-2 px-3.5 py-2.5 text-xs font-medium ${tab === 'followups' ? 'border-[#6d55bd] text-[#4a3e8a]' : 'border-transparent text-gray-500'}`}
        >
          Follow-ups ({tasks.length})
        </button>
      </nav>

      {feedback && (
        <div className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] px-4 py-2.5 text-xs text-[#4a3e8a] flex justify-between">
          <span>{feedback}</span>
          <button type="button" onClick={() => setFeedback(null)} className="underline font-semibold">Dismiss</button>
        </div>
      )}

      {/* TAB 1: RETROSPECTIVES */}
      {tab === 'retrospectives' && (
        <div className="space-y-5">
          {/* 3 Summary Cards matching Screenshot 4 */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <div className="text-xs text-gray-500">Incidents with Overdue Retrospective Steps</div>
              <div className="mt-2 text-2xl font-semibold text-red-600">{summary.overdue_count}</div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <div className="text-xs text-gray-500">Incidents with Incomplete Retrospective Steps</div>
              <div className="mt-2 text-2xl font-semibold text-amber-600">{summary.incomplete_count}</div>
            </div>
            <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <div className="text-xs text-gray-500">Average Time to Complete Retrospective</div>
              <div className="mt-2 text-2xl font-semibold text-gray-900">
                {summary.avg_completion_hours !== null ? `${summary.avg_completion_hours}h` : '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search retrospectives..." className="w-60 rounded-lg border px-3 py-1.5 text-xs" />
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border px-2.5 py-1.5 text-xs">
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="in_review">In Review</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            {selected.length > 0 && role !== 'viewer' && (
              <button
                type="button"
                onClick={async () => {
                  await api.post('/post-incident/retrospectives/bulk', { retro_ids: selected, action: 'complete' });
                  setSelected([]);
                  await load();
                }}
                className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Mark {selected.length} Completed
              </button>
            )}
          </div>

          {retros.length === 0 ? (
            <EmptyState
              title="No retrospectives yet"
              description="Open an incident and click 'Draft Retrospective (Groq)' to generate a post-mortem report from real incident data."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-gray-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-gray-50 text-gray-600">
                  <tr>
                    <th className="p-3 w-8">
                      <input
                        type="checkbox"
                        checked={selected.length === retros.length && retros.length > 0}
                        onChange={() => setSelected(selected.length === retros.length ? [] : retros.map((r) => r.id))}
                        aria-label="Select all retrospectives"
                      />
                    </th>
                    <th className="p-3">Incident</th>
                    <th className="p-3">Severity</th>
                    <th className="p-3">Incident Status</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Retro Status</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {retros.map((r) => {
                    const exp = expandedId === r.id;
                    return (
                      <React.Fragment key={r.id}>
                        <tr className="hover:bg-gray-50/70">
                          <td className="p-3">
                            <input
                              type="checkbox"
                              checked={selected.includes(r.id)}
                              onChange={() => setSelected((p) => (p.includes(r.id) ? p.filter((x) => x !== r.id) : [...p, r.id]))}
                            />
                          </td>
                          <td className="p-3">
                            <button type="button" onClick={() => setExpandedId(exp ? null : r.id)} className="inline-flex items-center gap-1.5 font-medium text-gray-900">
                              {exp ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                              <span className="font-mono text-[#6d55bd]">{r.incident_key}</span>
                              <span>{r.incident_title}</span>
                              {r.is_simulation && (
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">SIM</span>
                              )}
                            </button>
                          </td>
                          <td className="p-3">{r.incident_severity && <SeverityBadge severity={r.incident_severity} />}</td>
                          <td className="p-3">{r.incident_status && <StatusBadge status={r.incident_status} />}</td>
                          <td className="p-3 font-mono text-gray-500">{new Date(r.incident_date).toLocaleDateString()}</td>
                          <td className="p-3">
                            <span className={`rounded-full px-2 py-0.5 font-medium ${r.status === 'completed' ? 'bg-emerald-50 text-emerald-700' : r.is_overdue ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>
                              {r.is_overdue ? 'Overdue' : r.status}
                            </span>
                          </td>
                          <td className="p-3">
                            <div className="flex gap-1.5">
                              <Link to={`/incidents/${r.incident_id}`} className="rounded border px-2 py-1 hover:bg-gray-50">Incident</Link>
                              {role !== 'viewer' && (
                                <>
                                  <button type="button" onClick={() => setEditingRetro({ ...r, verify_root_cause: r.root_cause_status === 'CONFIRMED' })} className="rounded border px-2 py-1 hover:bg-gray-50">Edit</button>
                                  <button type="button" onClick={() => handleApproveRetro(r.id)} className="inline-flex items-center gap-1 rounded bg-[#6d55bd] px-2.5 py-1 font-medium text-white">
                                    <Sparkles className="h-3 w-3" /> {r.hindsight_retained ? 'Retained' : 'Approve & Retain'}
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                        {exp && (
                          <tr className="bg-gray-50/70">
                            <td colSpan={7} className="p-5 space-y-3">
                              <div className="grid gap-3 md:grid-cols-2">
                                <div className="rounded-lg border border-gray-200 bg-white p-3">
                                  <strong className="text-gray-700">Summary:</strong>
                                  <p className="mt-1 text-gray-800">{r.summary || <span className="italic text-gray-400">No summary yet — click Edit to add.</span>}</p>
                                </div>
                                <div className="rounded-lg border border-gray-200 bg-white p-3">
                                  <div className="flex items-center justify-between gap-2">
                                    <strong className="text-gray-700">Root Cause:</strong>
                                    <span className="rounded border border-[#d9cffa] bg-[#f7f5ff] px-1.5 py-0.5 font-mono text-[10px] text-[#4a3e8a]">
                                      {r.root_cause_status || 'NEEDS_VERIFICATION'}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-gray-800">{r.root_cause || <span className="italic text-gray-400">Pending engineer verification</span>}</p>
                                </div>
                                <div className="rounded-lg border border-gray-200 bg-white p-3">
                                  <strong className="text-gray-700">Business Impact:</strong>
                                  <p className="mt-1 text-gray-800">{r.business_impact || <span className="italic text-gray-400">Not recorded</span>}</p>
                                </div>
                                <div className="rounded-lg border border-gray-200 bg-white p-3">
                                  <strong className="text-gray-700">Technical Impact:</strong>
                                  <p className="mt-1 text-gray-800">{r.technical_impact || <span className="italic text-gray-400">Not recorded</span>}</p>
                                </div>
                              </div>
                              {r.timeline_summary && (
                                <div className="rounded-lg border border-gray-200 bg-white p-3">
                                  <div className="font-semibold text-gray-700">Incident Timeline</div>
                                  <p className="mt-1 whitespace-pre-wrap text-gray-800">{r.timeline_summary}</p>
                                </div>
                              )}
                              <div className="grid gap-3 md:grid-cols-3">
                                <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3">
                                  <div className="font-semibold text-emerald-800">Successful Resolution Steps</div>
                                  {r.successful_steps.length > 0 ? (
                                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-700">
                                      {r.successful_steps.map((s, idx) => <li key={idx}>{s}</li>)}
                                    </ul>
                                  ) : <p className="mt-1 italic text-gray-400">None recorded</p>}
                                </div>
                                <div className="rounded-lg border border-red-200 bg-red-50/40 p-3">
                                  <div className="font-semibold text-red-800">Failed Resolution Attempts</div>
                                  {r.failed_steps.length > 0 ? (
                                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-700">
                                      {r.failed_steps.map((s, idx) => <li key={idx}>{s}</li>)}
                                    </ul>
                                  ) : <p className="mt-1 italic text-gray-400">None recorded</p>}
                                </div>
                                <div className="rounded-lg border border-gray-200 bg-white p-3">
                                  <div className="font-semibold text-gray-700">Runbooks Used</div>
                                  {r.runbooks_used.length > 0 ? (
                                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-700">
                                      {r.runbooks_used.map((s, idx) => <li key={idx}>{s}</li>)}
                                    </ul>
                                  ) : <p className="mt-1 italic text-gray-400">None recorded</p>}
                                </div>
                              </div>
                              {(r.what_went_well.length > 0 || r.what_went_wrong.length > 0 || (r.preventive_actions && r.preventive_actions.length > 0)) && (
                                <div className="grid gap-3 md:grid-cols-3">
                                  <div className="rounded-lg border border-gray-200 bg-white p-3">
                                    <div className="font-semibold text-gray-700">What Went Well</div>
                                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-700">
                                      {r.what_went_well.map((w, idx) => <li key={idx}>{w}</li>)}
                                    </ul>
                                  </div>
                                  <div className="rounded-lg border border-gray-200 bg-white p-3">
                                    <div className="font-semibold text-gray-700">What Went Wrong</div>
                                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-700">
                                      {r.what_went_wrong.map((w, idx) => <li key={idx}>{w}</li>)}
                                    </ul>
                                  </div>
                                  <div className="rounded-lg border border-gray-200 bg-white p-3">
                                    <div className="font-semibold text-gray-700">Preventive Actions</div>
                                    <ul className="mt-1 list-disc pl-4 space-y-0.5 text-gray-700">
                                      {(r.preventive_actions || []).map((p, idx) => <li key={idx}>{p.title} {p.priority ? `(${p.priority})` : ''}</li>)}
                                    </ul>
                                  </div>
                                </div>
                              )}
                              <div className="rounded-lg border border-[#d9cffa] bg-white p-3">
                                <div className="font-semibold text-[#4a3e8a]">Lessons Learned</div>
                                <p className="mt-1 text-gray-800">{r.lessons_learned || <span className="italic text-gray-400">None recorded</span>}</p>
                                {r.hindsight_retained && (
                                  <div className="mt-1 text-[11px] text-emerald-700 inline-flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3" /> Retained to Hindsight ({r.hindsight_memory_id})
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: FOLLOW-UPS */}
      {tab === 'followups' && (
        <div className="space-y-4">
          {role !== 'viewer' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!taskTitle.trim()) return;
                await api.post('/post-incident/follow-ups', {
                  title: taskTitle.trim(),
                  priority: taskPriority,
                  assigned_user_id: taskAssignee ? Number(taskAssignee) : null,
                  due_date: taskDue ? new Date(taskDue).toISOString() : null,
                });
                setTaskTitle('');
                await load();
              }}
              className="flex flex-wrap gap-2 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs"
            >
              <input type="text" required value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder="Follow-up task title..." className="flex-1 min-w-48 rounded-lg border bg-white px-3 py-1.5" />
              <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5">
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5">
                <option value="">Unassigned</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
              <input type="date" value={taskDue} onChange={(e) => setTaskDue(e.target.value)} className="rounded-lg border bg-white px-2.5 py-1.5" />
              <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">
                <Plus className="h-3.5 w-3.5" /> Add Task
              </button>
            </form>
          )}

          {tasks.length === 0 ? (
            <EmptyState title="No follow-up tasks" description="Create preventive follow-up tasks linked to resolved incidents." />
          ) : (
            <div className="space-y-2">
              {tasks.map((t) => (
                <div key={t.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 p-3.5 text-xs">
                  <div>
                    <div className="font-semibold text-gray-900 flex items-center gap-2">
                      {t.title}
                      {t.is_overdue && <span className="rounded bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700">Overdue</span>}
                    </div>
                    <div className="text-gray-500 mt-0.5">
                      Priority: {t.priority} · Assignee: {t.assigned_user_name || 'Unassigned'} {t.due_date ? `· Due ${new Date(t.due_date).toLocaleDateString()}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={t.status}
                      onChange={async (e) => {
                        await api.put(`/post-incident/follow-ups/${t.id}`, { ...t, status: e.target.value });
                        await load();
                      }}
                      className="rounded border px-2 py-1"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="done">Done</option>
                    </select>
                    <button type="button" onClick={() => api.del(`/post-incident/follow-ups/${t.id}`).then(load)} className="text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Edit Retrospective Modal */}
      {editingRetro && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-2xl rounded-2xl border bg-white p-6 shadow-xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-base font-semibold text-gray-900">Edit Retrospective</h2>
            <form onSubmit={handleSaveEdit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="font-medium text-gray-700">Summary</label>
                <textarea rows={2} value={editingRetro.summary} onChange={(e) => setEditingRetro({ ...editingRetro, summary: e.target.value })} className="mt-1 w-full rounded border p-2" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-medium text-gray-700">Business Impact</label>
                  <textarea rows={2} value={editingRetro.business_impact} onChange={(e) => setEditingRetro({ ...editingRetro, business_impact: e.target.value })} className="mt-1 w-full rounded border p-2" />
                </div>
                <div>
                  <label className="font-medium text-gray-700">Technical Impact</label>
                  <textarea rows={2} value={editingRetro.technical_impact} onChange={(e) => setEditingRetro({ ...editingRetro, technical_impact: e.target.value })} className="mt-1 w-full rounded border p-2" />
                </div>
              </div>
              <div>
                <label className="font-medium text-gray-700">Root Cause</label>
                <textarea rows={2} value={editingRetro.root_cause} onChange={(e) => setEditingRetro({ ...editingRetro, root_cause: e.target.value })} className="mt-1 w-full rounded border p-2" />
                <label className="mt-1.5 inline-flex items-center gap-2 text-[11px] text-gray-700">
                  <input
                    type="checkbox"
                    checked={Boolean(editingRetro.verify_root_cause)}
                    onChange={(e) => setEditingRetro({ ...editingRetro, verify_root_cause: e.target.checked })}
                  />
                  Mark root cause as engineer-verified (CONFIRMED)
                </label>
              </div>
              <div>
                <label className="font-medium text-gray-700">Timeline Summary</label>
                <textarea rows={2} value={editingRetro.timeline_summary} onChange={(e) => setEditingRetro({ ...editingRetro, timeline_summary: e.target.value })} className="mt-1 w-full rounded border p-2" />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-medium text-gray-700">Successful Steps (one per line)</label>
                  <textarea rows={2} value={editingRetro.successful_steps.join('\n')} onChange={(e) => setEditingRetro({ ...editingRetro, successful_steps: e.target.value.split('\n').filter(Boolean) })} className="mt-1 w-full rounded border p-2" />
                </div>
                <div>
                  <label className="font-medium text-gray-700">Failed Steps (one per line)</label>
                  <textarea rows={2} value={editingRetro.failed_steps.join('\n')} onChange={(e) => setEditingRetro({ ...editingRetro, failed_steps: e.target.value.split('\n').filter(Boolean) })} className="mt-1 w-full rounded border p-2" />
                </div>
              </div>
              <div>
                <label className="font-medium text-gray-700">Runbooks Used (one per line)</label>
                <input type="text" value={editingRetro.runbooks_used.join(', ')} onChange={(e) => setEditingRetro({ ...editingRetro, runbooks_used: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} className="mt-1 w-full rounded border p-2" />
              </div>
              <div>
                <label className="font-medium text-gray-700">Lessons Learned</label>
                <textarea rows={2} value={editingRetro.lessons_learned} onChange={(e) => setEditingRetro({ ...editingRetro, lessons_learned: e.target.value })} className="mt-1 w-full rounded border p-2" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditingRetro(null)} className="rounded px-3 py-1.5 text-gray-600 hover:bg-gray-100">Cancel</button>
                <button type="submit" className="rounded bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
