import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, AlertTriangle, Bell, Server, BookOpen, FileText } from 'lucide-react';
import { api } from '../api/client';

interface SearchResults {
  incidents: Array<{ id: number; key: string; title: string; severity: string; status: string }>;
  alerts: Array<{ id: number; key: string; title: string; urgency: string; status: string }>;
  services: Array<{ id: number; name: string; slug: string; status: string }>;
  runbooks: Array<{ id: number; code: string; title: string }>;
  retrospectives: Array<{ id: number; incident_id: number; title: string; status: string }>;
}

export const GlobalSearchModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const dlgRef = useRef<HTMLDialogElement>(null);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResults | null>(null);

  useEffect(() => {
    const dlg = dlgRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      if (!query.trim()) {
        setResults(null);
        return;
      }
      api.get<SearchResults>(`/dashboard/search?q=${encodeURIComponent(query)}`).then(setResults).catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [query, open]);

  const go = (path: string) => {
    onClose();
    setQuery('');
    navigate(path);
  };

  return (
    <dialog
      ref={dlgRef}
      aria-labelledby="global-search-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="w-full max-w-xl rounded-xl border border-gray-200 bg-white p-0 shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-gray-200 px-4 py-3">
        <Search className="h-4 w-4 text-gray-400" />
        <input
          id="global-search-title"
          autoFocus
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search incidents, alerts, services, runbooks, retrospectives..."
          className="flex-1 text-sm text-gray-900 outline-none placeholder:text-gray-400"
        />
        <button type="button" onClick={onClose} aria-label="Close search" className="rounded p-1 text-gray-400 hover:bg-gray-100">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-96 overflow-y-auto p-3 text-xs">
        {!query.trim() ? (
          <div className="py-8 text-center text-gray-400">Type to search across your workspace records...</div>
        ) : !results ? (
          <div className="py-8 text-center text-gray-400">Searching...</div>
        ) : (
          <div className="space-y-4">
            {results.incidents.length > 0 && (
              <div>
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase text-gray-400">Incidents</div>
                {results.incidents.map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => go(`/incidents/${i.id}`)}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-[#f7f5ff]"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 text-[#6d55bd]" />
                    <span className="font-mono font-semibold text-[#6d55bd]">{i.key}</span>
                    <span className="flex-1 truncate text-gray-900">{i.title}</span>
                    <span className="text-[11px] text-gray-500">{i.severity}</span>
                  </button>
                ))}
              </div>
            )}

            {results.alerts.length > 0 && (
              <div>
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase text-gray-400">Alerts</div>
                {results.alerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => go('/alerts')}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-[#f7f5ff]"
                  >
                    <Bell className="h-3.5 w-3.5 text-amber-600" />
                    <span className="font-mono font-semibold text-gray-700">{a.key}</span>
                    <span className="flex-1 truncate text-gray-900">{a.title}</span>
                  </button>
                ))}
              </div>
            )}

            {results.services.length > 0 && (
              <div>
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase text-gray-400">Services</div>
                {results.services.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => go('/catalogs')}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-[#f7f5ff]"
                  >
                    <Server className="h-3.5 w-3.5 text-gray-500" />
                    <span className="flex-1 truncate text-gray-900">{s.name}</span>
                    <span className="text-[11px] text-gray-500">{s.status}</span>
                  </button>
                ))}
              </div>
            )}

            {results.runbooks.length > 0 && (
              <div>
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase text-gray-400">Runbooks</div>
                {results.runbooks.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => go('/catalogs')}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-[#f7f5ff]"
                  >
                    <BookOpen className="h-3.5 w-3.5 text-[#6d55bd]" />
                    <span className="font-mono text-[#6d55bd]">{r.code}</span>
                    <span className="flex-1 truncate text-gray-900">{r.title}</span>
                  </button>
                ))}
              </div>
            )}

            {results.retrospectives.length > 0 && (
              <div>
                <div className="mb-1 px-2 text-[11px] font-semibold uppercase text-gray-400">Retrospectives</div>
                {results.retrospectives.map((rt) => (
                  <button
                    key={rt.id}
                    type="button"
                    onClick={() => go('/post-incident')}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-[#f7f5ff]"
                  >
                    <FileText className="h-3.5 w-3.5 text-gray-500" />
                    <span className="flex-1 truncate text-gray-900">{rt.title}</span>
                  </button>
                ))}
              </div>
            )}

            {results.incidents.length + results.alerts.length + results.services.length + results.runbooks.length + results.retrospectives.length === 0 && (
              <div className="py-6 text-center text-gray-400">No matching records found.</div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
};
