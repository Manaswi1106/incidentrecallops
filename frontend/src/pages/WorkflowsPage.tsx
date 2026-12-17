import React, { useEffect, useState } from 'react';
import { GitBranch, Play, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState } from '../components/StatusBadge';

interface WorkflowRow {
  id: number;
  name: string;
  description: string;
  trigger_type: string;
  conditions: Array<{ field: string; op: string; value: string }>;
  actions: Array<{ type: string; params?: Record<string, unknown> }>;
  enabled: boolean;
}

interface ExecRow {
  id: number;
  workflow_id: number;
  trigger_event: string;
  entity_ref: string;
  status: string;
  actions_log: Array<Record<string, unknown>>;
  error_message: string;
  executed_at: string;
}

export const WorkflowsPage: React.FC = () => {
  const { workspace, role } = useAuth();
  const [workflows, setWorkflows] = useState<WorkflowRow[]>([]);
  const [executions, setExecutions] = useState<ExecRow[]>([]);

  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState('incident_created');
  const [condVal, setCondVal] = useState('SEV0');
  const [actionType, setActionType] = useState('retrieve_hindsight');

  const load = async () => {
    const res = await api.get<{ workflows: WorkflowRow[]; executions: ExecRow[] }>('/workflows');
    setWorkflows(res.workflows);
    setExecutions(res.executions);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [workspace?.id]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api.post('/workflows', {
      name: name.trim(),
      trigger_type: trigger,
      conditions: condVal ? [{ field: 'severity', op: 'equals', value: condVal }] : [],
      actions: [{ type: actionType, params: { channel: 'in_app' } }],
      enabled: true,
    });
    setName('');
    await load();
  };

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
          <GitBranch className="h-5 w-5 text-[#6d55bd]" /> Workflows
        </h1>
        <p className="text-xs text-gray-500">
          Database-backed automation triggers, conditions, and actions executed in real time across the incident lifecycle.
        </p>
      </div>

      {role === 'admin' && (
        <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-5 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs">
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Workflow name..." className="rounded-lg border bg-white px-3 py-1.5" />
          <select value={trigger} onChange={(e) => setTrigger(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
            <option value="alert_received">Trigger: Alert Received</option>
            <option value="incident_created">Trigger: Incident Created</option>
            <option value="severity_changed">Trigger: Severity Changed</option>
            <option value="incident_unacknowledged">Trigger: Unacknowledged</option>
            <option value="incident_resolved">Trigger: Incident Resolved</option>
            <option value="retrospective_approved">Trigger: Retro Approved</option>
          </select>
          <input value={condVal} onChange={(e) => setCondVal(e.target.value)} placeholder="Severity filter (e.g. SEV0, blank=any)" className="rounded-lg border bg-white px-3 py-1.5" />
          <select value={actionType} onChange={(e) => setActionType(e.target.value)} className="rounded-lg border bg-white px-3 py-1.5">
            <option value="retrieve_hindsight">Action: Retrieve Hindsight</option>
            <option value="notify_oncall">Action: Notify On-Call</option>
            <option value="create_follow_up">Action: Create Follow-up Task</option>
          </select>
          <button type="submit" className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#6d55bd] px-4 py-1.5 font-semibold text-white">
            <Plus className="h-3.5 w-3.5" /> Create Workflow
          </button>
        </form>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-900">Configured Workflows ({workflows.length})</h2>
          {workflows.length === 0 ? (
            <EmptyState title="No workflows configured" description="Create a workflow rule above to automate Hindsight lookups, notifications, and follow-up tasks." />
          ) : (
            workflows.map((w) => (
              <div key={w.id} className="rounded-xl border border-gray-200 bg-white p-4 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-900">{w.name}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => api.post(`/workflows/${w.id}/toggle`).then(load)}
                      className={`rounded-full px-2.5 py-0.5 font-medium ${w.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}
                    >
                      {w.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    <button type="button" onClick={() => api.post(`/workflows/${w.id}/test-run`).then(load)} title="Execute workflow now" className="rounded border px-2 py-0.5 hover:bg-gray-50 inline-flex items-center gap-1">
                      <Play className="h-3 w-3" /> Run
                    </button>
                    {role === 'admin' && (
                      <button type="button" onClick={() => api.del(`/workflows/${w.id}`).then(load)} className="text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                    )}
                  </div>
                </div>
                <div className="text-gray-500 font-mono">
                  Trigger: {w.trigger_type} · Actions: {w.actions.map((a) => a.type).join(', ')}
                </div>
              </div>
            ))
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-gray-900">Execution History ({executions.length})</h2>
          {executions.length === 0 ? (
            <EmptyState title="No workflow executions yet" description="Executions appear automatically when triggers fire or when tested manually." />
          ) : (
            <div className="space-y-2 max-h-[500px] overflow-y-auto">
              {executions.map((ex) => (
                <div key={ex.id} className="rounded-xl border border-gray-200 bg-white p-3.5 text-xs">
                  <div className="flex justify-between">
                    <span className="font-mono font-semibold text-[#6d55bd]">{ex.trigger_event} ({ex.entity_ref})</span>
                    <span className={`rounded-full px-2 py-0.5 font-medium ${ex.status === 'succeeded' ? 'bg-emerald-50 text-emerald-700' : ex.status === 'skipped' ? 'bg-gray-100 text-gray-600' : 'bg-red-50 text-red-700'}`}>
                      {ex.status}
                    </span>
                  </div>
                  <div className="mt-1 text-gray-500">{JSON.stringify(ex.actions_log)}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
