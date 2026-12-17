import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrainCircuit, Search, Sparkles, RefreshCw, AlertCircle, CheckCircle2, Database, Send } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { EmptyState } from '../components/StatusBadge';
import { MarkdownContent } from '../components/MarkdownContent';

interface StatusInfo {
  hindsight: { connected: boolean; status: string; endpoint: string; error: string };
  groq: { connected: boolean; status: string; model: string; error: string };
  sentry: { connected: boolean; status: string; error: string };
  otel?: { connected: boolean; status: string; error: string };
}

interface BandStatus {
  provider: string;
  connected: boolean;
  status: string;
  error: string;
}

interface RecallMemoryItem {
  id: string;
  type: string;
  text: string;
  source_incident_key?: string | null;
  relevance_score?: number | null;
  outcome?: string;
  verified?: boolean;
  is_simulation?: boolean;
}

interface MemoryRefRow {
  id: number;
  bank_id: string;
  hindsight_memory_id: string | null;
  operation: string;
  incident_id: number | null;
  verified_outcome: boolean;
  outcome_label: string;
  summary_preview: string;
  status: string;
  error_detail: string;
  created_at: string;
}

export const AiAgentsPage: React.FC = () => {
  const { workspace } = useAuth();
  const [status, setStatus] = useState<StatusInfo | null>(null);
  const [bandStatus, setBandStatus] = useState<BandStatus | null>(null);
  const [apps, setApps] = useState<Array<{ id: number; name: string; hindsight_bank_id: string }>>([]);
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [search, setSearch] = useState('');

  // Q&A Agent
  const [question, setQuestion] = useState('');
  const [qaReply, setQaReply] = useState<{ ok: boolean; answer: string; error: string; hindsight_status: string; hindsight_error: string; hindsight_memories: RecallMemoryItem[] } | null>(null);
  const [asking, setAsking] = useState(false);

  // Hindsight Explorer
  const [recallQuery, setRecallQuery] = useState('');
  const [recallRes, setRecallRes] = useState<{ ok: boolean; status: string; error?: string; results: RecallMemoryItem[] } | null>(null);
  const [reflectRes, setReflectRes] = useState<{ ok: boolean; status: string; error?: string; reflection: string; based_on?: string[]; insufficient_data?: boolean } | null>(null);
  const [liveMemories, setLiveMemories] = useState<{ ok: boolean; status: string; error?: string; items: Array<Record<string, unknown>> } | null>(null);
  const [activity, setActivity] = useState<MemoryRefRow[]>([]);

  const loadStatusAndExplorer = async (probe = false) => {
    const [st, ap, mem, band] = await Promise.all([
      api.get<StatusInfo>(`/ai/status?probe=${probe}`),
      api.get<Array<{ id: number; name: string; hindsight_bank_id: string }>>('/catalogs/applications'),
      api.get<{ hindsight_live: typeof liveMemories; learning_activity: MemoryRefRow[] }>(
        `/ai/hindsight/memories?${selectedAppId ? `application_id=${selectedAppId}&` : ''}search=${encodeURIComponent(search)}`
      ),
      api.get<BandStatus>('/ai/band-desktop').catch(() => null),
    ]);
    setStatus(st);
    setApps(ap);
    setLiveMemories(mem.hindsight_live);
    setActivity(mem.learning_activity);
    if (band) setBandStatus(band);
  };

  useEffect(() => {
    loadStatusAndExplorer(true).catch(() => {});
  }, [workspace?.id, selectedAppId, search]);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    try {
      const res = await api.post<NonNullable<typeof qaReply>>('/ai/ask', {
        question: question.trim(),
        application_id: selectedAppId ? Number(selectedAppId) : null,
      });
      setQaReply(res);
    } finally {
      setAsking(false);
    }
  };

  const handleRecall = async () => {
    if (!recallQuery.trim()) return;
    setRecallRes(await api.post('/ai/hindsight/recall', { application_id: selectedAppId ? Number(selectedAppId) : null, query: recallQuery }));
  };

  const handleReflect = async () => {
    if (!recallQuery.trim()) return;
    setReflectRes(await api.post('/ai/hindsight/reflect', { application_id: selectedAppId ? Number(selectedAppId) : null, query: recallQuery }));
  };

  const quickQuestions = [
    'What caused our recent incidents?',
    'Have we experienced this error before?',
    'Which solution worked previously and which failed?',
    'Which runbook should we follow?',
    'What lessons did we learn from previous incidents?',
  ];

  return (
    <div className="p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6">
      {/* Header & Real Integration Health */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 flex items-center gap-2">
            <BrainCircuit className="h-5 w-5 text-[#6d55bd]" /> AI &amp; Agents · Vectorize Hindsight
          </h1>
          <p className="text-xs text-gray-500">
            Central experiential memory and Groq investigation engine. All memory records and answers originate from real APIs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadStatusAndExplorer(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium hover:bg-gray-50"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry Connection Probe
        </button>
      </div>

      {/* Integration Status Cards (Honest) */}
      {status && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {[
            { title: 'Vectorize Hindsight', info: status.hindsight },
            { title: 'Groq LLM', info: status.groq },
            { title: 'Sentry Monitoring', info: status.sentry },
            ...(status.otel ? [{ title: 'OpenTelemetry', info: status.otel }] : []),
            ...(bandStatus ? [{ title: 'Band AI Desktop', info: bandStatus }] : []),
          ].map((item) => (
            <div key={item.title} className="rounded-xl border border-gray-200 bg-white p-4 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-gray-900">{item.title}</span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ${item.info.connected ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                  {item.info.connected ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                  {item.info.connected ? 'Connected' : item.info.status === 'not_connected' ? 'Not Connected' : 'Error'}
                </span>
              </div>
              {item.info.error && (
                <p className="mt-2 text-red-600">
                  {item.info.error}{' '}
                  <Link to="/settings" className="font-semibold text-[#6d55bd] underline">Configure in Settings →</Link>
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Ask RecallOps AI Agent (Groq + Hindsight) */}
      <section className="rounded-xl border border-[#d9cffa] bg-[#fbfaff] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#6d55bd]" /> Ask AI Investigation Agent
          </h2>
          <select
            aria-label="Filter by application memory bank"
            value={selectedAppId}
            onChange={(e) => setSelectedAppId(e.target.value)}
            className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs"
          >
            <option value="">All Workspace Applications</option>
            {apps.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.hindsight_bank_id})</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {quickQuestions.map((qq) => (
            <button key={qq} type="button" onClick={() => setQuestion(qq)} className="rounded-full border border-[#d9cffa] bg-white px-2.5 py-1 text-[11px] text-[#4a3e8a] hover:bg-[#ebe5ff]">
              {qq}
            </button>
          ))}
        </div>

        <form onSubmit={handleAsk} className="flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about past root causes, working solutions, failed attempts, or runbooks..."
            className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={asking}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#6d55bd] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4a3e8a] disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" /> {asking ? 'Thinking...' : 'Ask Agent'}
          </button>
        </form>

        {qaReply && (
          <div className="rounded-xl border border-gray-200 bg-white p-4 text-xs space-y-2">
            {!qaReply.ok ? (
              <div className="text-red-700 font-medium">{qaReply.error}</div>
            ) : (
              <MarkdownContent content={qaReply.answer} className="text-sm" />
            )}
            <div className="text-[11px] text-gray-500">
              Hindsight status: {qaReply.hindsight_status} {qaReply.hindsight_error ? `(${qaReply.hindsight_error})` : `· ${qaReply.hindsight_memories.length} memories retrieved`}
            </div>
          </div>
        )}
      </section>

      {/* Hindsight Memory Explorer */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-4">
          <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            <Search className="h-4 w-4 text-[#6d55bd]" /> Hindsight Recall &amp; Reflect Explorer
          </h2>
          <div className="flex gap-2">
            <input
              type="text"
              value={recallQuery}
              onChange={(e) => setRecallQuery(e.target.value)}
              placeholder="Search Hindsight memories..."
              className="flex-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs"
            />
            <button type="button" onClick={handleRecall} className="rounded-lg bg-[#6d55bd] px-3 py-1.5 text-xs font-semibold text-white">Recall</button>
            <button type="button" onClick={handleReflect} className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white">Reflect</button>
          </div>

          {recallRes && (
            <div className="space-y-2 text-xs">
              {!recallRes.ok ? (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{recallRes.error}</div>
              ) : recallRes.results.length === 0 ? (
                <div className="text-gray-500">No memories matched in this bank.</div>
              ) : (
                recallRes.results.map((m, i) => (
                  <div key={i} className="rounded-lg border border-gray-200 p-3 space-y-1.5">
                    <div className="flex flex-wrap gap-1.5 text-[10px]">
                      {m.source_incident_key && <span className="rounded bg-[#ebe5ff] px-1.5 py-0.5 font-mono font-semibold text-[#4a3e8a]">{m.source_incident_key}</span>}
                      {m.outcome && <span className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-700">{m.outcome}</span>}
                      {m.verified !== undefined && (
                        <span className={`rounded px-1.5 py-0.5 ${m.verified ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                          {m.verified ? 'verified' : 'unverified'}
                        </span>
                      )}
                      {m.is_simulation && <span className="rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700">SIMULATION</span>}
                      {m.relevance_score !== null && m.relevance_score !== undefined && (
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-gray-600">score: {m.relevance_score}</span>
                      )}
                    </div>
                    <p className="text-gray-800">{m.text}</p>
                  </div>
                ))
              )}
            </div>
          )}

          {reflectRes && (
            <div className="rounded-lg border border-[#d9cffa] bg-[#f7f5ff] p-3 text-xs space-y-2">
              {!reflectRes.ok ? (
                <span className="text-red-700">{reflectRes.error}</span>
              ) : reflectRes.insufficient_data || !reflectRes.reflection ? (
                <span className="text-gray-600">Insufficient retained historical memories in this bank to generate a reflection yet.</span>
              ) : (
                <>
                  <MarkdownContent content={reflectRes.reflection} />
                  {reflectRes.based_on && reflectRes.based_on.length > 0 && (
                    <div className="border-t border-[#d9cffa] pt-2 text-[11px] text-[#4a3e8a]">
                      Grounded in {reflectRes.based_on.length} retained memory unit(s).
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="border-t pt-4">
            <h3 className="text-xs font-semibold text-gray-700 mb-2 flex items-center gap-1.5">
              <Database className="h-3.5 w-3.5" /> Live Hindsight Bank Records
            </h3>
            {liveMemories && !liveMemories.ok ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{liveMemories.error}</div>
            ) : !liveMemories || liveMemories.items.length === 0 ? (
              <EmptyState title="No Hindsight records in selected bank" description="Retained resolution attempts and approved retrospectives will appear here." />
            ) : (
              <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                {liveMemories.items.map((it, idx) => (
                  <div key={idx} className="rounded border p-2.5 text-gray-800">{JSON.stringify(it)}</div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Learning Activity Log */}
        <section className="rounded-xl border border-gray-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-gray-900">Learning Activity &amp; Sync References</h2>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter logs..." className="rounded-lg border px-2.5 py-1 text-xs" />
          </div>
          {activity.length === 0 ? (
            <EmptyState title="No Hindsight operations yet" description="Retain, recall, and reflect calls will be audited here." />
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto text-xs">
              {activity.map((a) => (
                <div key={a.id} className="rounded-lg border border-gray-200 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-[#6d55bd] uppercase">{a.operation} · {a.bank_id}</span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${a.status === 'synced' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                      {a.status}
                    </span>
                  </div>
                  <p className="mt-1 text-gray-700">{a.summary_preview}</p>
                  {a.error_detail && <p className="mt-1 text-red-600">{a.error_detail}</p>}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
