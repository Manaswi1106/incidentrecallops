import React, { useState } from 'react';
import { Check, Shield, Eye, HelpCircle, UserCheck } from 'lucide-react';

export const ControlGovernance: React.FC = () => {
  const [decision, setDecision] = useState<'pending' | 'confirmed' | 'cancelled'>('pending');

  const principles = [
    {
      icon: Shield,
      title: 'Asks before it acts',
      desc: 'Severity, status pages, pull requests, and resolution. Anything consequential waits for a human.',
    },
    {
      icon: UserCheck,
      title: 'Acts as you',
      desc: 'Capped at the permissions of whoever confirmed, and credited to them in the immutable audit log.',
    },
    {
      icon: Eye,
      title: 'Shows its work',
      desc: 'Every root cause comes with Hindsight evidence, a confidence level, and what was ruled out.',
    },
    {
      icon: HelpCircle,
      title: "Says when it doesn't know",
      desc: 'When Hindsight and live evidence do not confirm a cause, the answer says so honestly.',
    },
  ];

  return (
    <section className="py-24 bg-white">
      <div className="mx-auto max-w-[88rem] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="text-3xl font-medium tracking-tight text-[#100f12] sm:text-5xl">
            Agents do the work and act within your permissions or approval.
          </h2>
        </div>

        {/* Approval Prompt + Live Audit Log */}
        <div className="mx-auto mt-14 grid max-w-5xl gap-6 lg:grid-cols-[1.1fr_1fr] items-stretch">
          <div className="rounded-3xl border border-[#f0f0f0] bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between text-xs text-[#65646e]">
              <span className="font-semibold text-[#100f12]">RecallOps APP</span>
              <span className="font-mono">2:24 AM</span>
            </div>
            <p className="mt-3 text-sm font-medium text-[#100f12]">Here&apos;s exactly what I&apos;m about to do:</p>
            <ul className="mt-3 space-y-2 text-sm text-[#535862]">
              <li className="rounded-xl bg-[#fbfaff] px-3.5 py-2 border border-[#f0f0f0]">Raise INC-2304 to SEV1</li>
              <li className="rounded-xl bg-[#fbfaff] px-3.5 py-2 border border-[#f0f0f0]">Page the edge escalation policy</li>
              <li className="rounded-xl bg-[#fbfaff] px-3.5 py-2 border border-[#f0f0f0]">Post to #leadership-incidents</li>
            </ul>
            <p className="mt-3 text-xs text-[#65646e]">Runs as Marco R. · within Marco&apos;s permissions</p>

            <div className="mt-5 flex items-center gap-3">
              {decision === 'confirmed' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-700 border border-emerald-200">
                  <Check className="h-4 w-4" /> Confirmed by Marco R.
                </span>
              ) : decision === 'cancelled' ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fafafa] px-4 py-2 text-xs font-semibold text-[#65646e] border border-[#d2d2d5]">
                  Declined by Marco R.
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setDecision('confirmed')}
                    className="rounded-full bg-[#6d55bd] px-5 py-2 text-xs font-semibold text-white hover:bg-[#4a3e8a] transition-colors"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setDecision('cancelled')}
                    className="rounded-full border border-[#d2d2d5] px-5 py-2 text-xs font-semibold text-[#535862] hover:bg-[#fafafa] transition-colors"
                  >
                    Cancel
                  </button>
                </>
              )}
              {decision !== 'pending' && (
                <button
                  type="button"
                  onClick={() => setDecision('pending')}
                  className="text-xs text-[#6d55bd] hover:underline ml-auto"
                >
                  Reset demo
                </button>
              )}
            </div>
          </div>

          <div className="rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-6 flex flex-col justify-between">
            <div className="text-sm font-semibold text-[#100f12] mb-4">Audit log</div>
            <ol className="space-y-3 text-xs">
              <li className="grid grid-cols-[4.75rem_1fr] gap-2 text-[#535862]">
                <span className="font-mono text-[#6d55bd]">02:24:02</span>
                <span><strong className="text-[#100f12]">@RecallOps</strong> proposed 3 actions · evidence attached</span>
              </li>
              <li className="grid grid-cols-[4.75rem_1fr] gap-2 text-[#535862]">
                <span className="font-mono text-[#6d55bd]">02:24:19</span>
                <span>
                  <strong className="text-[#100f12]">Marco R.</strong>{' '}
                  {decision === 'cancelled' ? 'cancelled proposal' : 'confirmed'}
                </span>
              </li>
              <li className="grid grid-cols-[4.75rem_1fr] gap-2 text-[#535862]">
                <span className="font-mono text-[#6d55bd]">02:24:19</span>
                <span>Severity SEV2 → SEV1 · as Marco R.</span>
              </li>
              <li className="grid grid-cols-[4.75rem_1fr] gap-2 text-[#535862]">
                <span className="font-mono text-[#6d55bd]">02:24:20</span>
                <span>Paged edge escalation policy · as Marco R.</span>
              </li>
              <li className="grid grid-cols-[4.75rem_1fr] gap-2 text-[#535862]">
                <span className="font-mono text-[#6d55bd]">02:24:21</span>
                <span>Posted to #leadership-incidents · as Marco R.</span>
              </li>
            </ol>
          </div>
        </div>

        {/* 4 Principles Grid */}
        <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {principles.map((p) => {
            const Icon = p.icon;
            return (
              <li key={p.title} className="rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-6">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-[#ebe5ff] text-[#6d55bd]">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <h3 className="mt-4 text-base font-semibold text-[#100f12]">{p.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-[#535862]">{p.desc}</p>
              </li>
            );
          })}
        </ul>

        {/* Compliance Banner */}
        <div
          className="mt-10 grid items-center gap-6 rounded-[2rem] border border-[#f0f0f0] p-8 lg:grid-cols-[1fr_auto]"
          style={{
            background:
              'radial-gradient(80% 120% at 100% 50%, #ebe5ff, transparent 70%), #fbfaff',
          }}
        >
          <div>
            <h3 className="text-xl font-semibold text-[#100f12]">
              Enterprise-grade security and compliance.
            </h3>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#535862]">
              SOC 2 Type II aligned controls, granular RBAC, private Hindsight memory banks per application,
              and a full audit trail. Your incident data is never used to train external foundation models.
            </p>
          </div>
          <ul className="flex flex-wrap gap-3 justify-center">
            {[
              { top: 'SOC 2', sub: 'Type II' },
              { top: 'HIPAA', sub: 'Compliant' },
              { top: 'GDPR', sub: 'Compliant' },
              { top: 'CCPA', sub: 'Compliant' },
            ].map((b) => (
              <li
                key={b.top}
                className="flex h-24 w-24 flex-col items-center justify-center rounded-full border-4 border-[#d9cffa] bg-[#f7f5ff] text-center text-[#6d55bd]"
              >
                <strong className="text-sm font-semibold">{b.top}</strong>
                <small className="text-[10px] font-medium uppercase tracking-wider">{b.sub}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
};
