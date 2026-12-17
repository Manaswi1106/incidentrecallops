import React from 'react';
import { AlertCircle, CheckCircle2, Clock, ShieldAlert } from 'lucide-react';

export const SeverityBadge: React.FC<{ severity: string }> = ({ severity }) => {
  const styles: Record<string, string> = {
    SEV0: 'bg-red-700 text-white border-red-800',
    SEV1: 'bg-[#c62424] text-white border-[#c62424]',
    SEV2: 'bg-amber-50 text-amber-800 border-amber-200',
    SEV3: 'bg-[#f7f5ff] text-[#6d55bd] border-[#d9cffa]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 border font-mono text-[11px] font-semibold ${
        styles[severity] || styles.SEV2
      }`}
    >
      {(severity === 'SEV0' || severity === 'SEV1') && <ShieldAlert className="h-3 w-3" aria-hidden="true" />}
      {severity}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const map: Record<string, { label: string; cls: string; icon: React.ReactNode }> = {
    active: { label: 'Active', cls: 'bg-red-50 text-red-700 border-red-200', icon: <AlertCircle className="h-3 w-3" /> },
    investigating: { label: 'Investigating', cls: 'bg-[#ebe5ff] text-[#4a3e8a] border-[#d9cffa]', icon: <Clock className="h-3 w-3" /> },
    mitigated: { label: 'Mitigated', cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: <Clock className="h-3 w-3" /> },
    resolved: { label: 'Resolved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: <CheckCircle2 className="h-3 w-3" /> },
    triggered: { label: 'Triggered', cls: 'bg-red-50 text-red-700 border-red-200', icon: <AlertCircle className="h-3 w-3" /> },
    acknowledged: { label: 'Acknowledged', cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: <Clock className="h-3 w-3" /> },
    escalated: { label: 'Escalated', cls: 'bg-[#ebe5ff] text-[#4a3e8a] border-[#d9cffa]', icon: <ShieldAlert className="h-3 w-3" /> },
    suppressed: { label: 'Suppressed', cls: 'bg-gray-100 text-gray-600 border-gray-200', icon: <Clock className="h-3 w-3" /> },
  };
  const cfg = map[status] || { label: status, cls: 'bg-gray-100 text-gray-700 border-gray-200', icon: null };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cfg.cls}`}>
      {cfg.icon}
      {cfg.label}
    </span>
  );
};

export const UrgencyBadge: React.FC<{ urgency: string }> = ({ urgency }) => {
  const cls: Record<string, string> = {
    high: 'bg-red-50 text-red-700 border-red-200',
    medium: 'bg-amber-50 text-amber-800 border-amber-200',
    low: 'bg-slate-100 text-slate-700 border-slate-200',
  };
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-medium capitalize ${cls[urgency] || cls.medium}`}>
      {urgency}
    </span>
  );
};

export const EmptyState: React.FC<{ title: string; description: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-6 py-10 text-center">
    <p className="text-sm font-medium text-gray-900">{title}</p>
    <p className="mt-1 text-xs text-gray-500 max-w-md mx-auto">{description}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
);
