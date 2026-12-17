import React, { useState } from 'react';
import { Smartphone, MessageSquare, Globe, Terminal } from 'lucide-react';

const SURFACES = [
  { id: 'mobile', label: 'Android and iOS', icon: Smartphone },
  { id: 'slack', label: 'Slack and Teams', icon: MessageSquare },
  { id: 'web', label: 'Web app', icon: Globe },
  { id: 'editor', label: 'Your editor', icon: Terminal },
] as const;

export const SurfaceShowcase: React.FC = () => {
  const [active, setActive] = useState<(typeof SURFACES)[number]['id']>('slack');

  return (
    <section className="py-20 bg-white">
      <div className="mx-auto max-w-[88rem] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <h2 className="text-3xl font-medium tracking-tight text-[#100f12] sm:text-4xl">
            One agent, on call wherever you are.
          </h2>
          <p className="mt-3 text-base text-[#535862]">
            Your phone, Slack, Teams, the web app, and your editor all reach the same Hindsight-powered agent
            with the same context, so everyone gets the same answer.
          </p>

          <div
            role="tablist"
            aria-label="RecallOps agent surfaces"
            className="mt-8 inline-flex flex-wrap justify-center gap-2 rounded-full border border-[#f0f0f0] bg-[#fbfaff] p-1.5"
          >
            {SURFACES.map((s) => {
              const Icon = s.icon;
              const selected = active === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActive(s.id)}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold transition-all ${
                    selected
                      ? 'bg-[#6d55bd] text-white shadow-sm'
                      : 'text-[#535862] hover:text-[#100f12]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mx-auto mt-10 max-w-4xl rounded-[2rem] border border-[#f0f0f0] bg-[#fbfaff] p-6 sm:p-10">
          {active === 'mobile' && (
            <div className="mx-auto max-w-sm rounded-[2rem] border-4 border-[#100f12] bg-white p-5 shadow-xl">
              <div className="text-xs font-mono text-[#65646e]">INC-2304 · api-gateway 5xx above 5%</div>
              <div className="mt-3 rounded-2xl bg-[#f7f5ff] p-3 text-xs font-medium text-[#4a3e8a]">
                What&apos;s the customer impact?
              </div>
              <div className="mt-2.5 rounded-2xl bg-[#fafafa] p-3 text-xs text-[#535862] leading-relaxed">
                About 18% of requests in us-east-1 return 503, and EU 5xx began climbing at 2:22 AM.
                1,204 subscribers notified. Fix #1288 ready for approval.
              </div>
              <div className="mt-3 flex gap-1.5 text-[11px]">
                <span className="rounded-full border border-[#d9cffa] px-2.5 py-1 text-[#6d55bd]">Catch me up</span>
                <span className="rounded-full border border-[#d9cffa] px-2.5 py-1 text-[#6d55bd]">What changed?</span>
                <span className="rounded-full border border-[#d9cffa] px-2.5 py-1 text-[#6d55bd]">Who&apos;s on it?</span>
              </div>
            </div>
          )}

          {active === 'slack' && (
            <div className="rounded-2xl border border-[#f0f0f0] bg-white p-6 shadow-sm space-y-4">
              <div className="font-mono text-xs font-semibold text-[#100f12]">#inc-2304-api-gateway-5xx</div>
              <div className="text-xs space-y-1">
                <div className="font-semibold text-[#100f12]">Priya S. <span className="font-normal text-[#65646e]">2:26 AM</span></div>
                <p className="text-[#535862]"><span className="font-mono text-[#6d55bd]">@RecallOps</span> what&apos;s the customer impact?</p>
              </div>
              <div className="rounded-xl bg-[#f7f5ff] p-4 text-xs leading-relaxed text-[#100f12]">
                <div className="font-semibold text-[#4a3e8a] mb-1">RecallOps APP · 2:26 AM</div>
                About 18% of requests in us-east-1 return 503, and EU 5xx began climbing at 2:22 AM.
                1,204 status page subscribers have been notified. A fix is in review as PR #1288 (Hindsight RB-GW-01).
              </div>
            </div>
          )}

          {active === 'web' && (
            <div className="rounded-2xl border border-[#f0f0f0] bg-white p-6 shadow-sm">
              <div className="text-xs text-[#65646e]">Incidents › api-gateway 5xx (INC-2304)</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-base font-semibold text-[#100f12]">api-gateway 5xx above 5%</span>
                <span className="rounded bg-[#c62424] px-2 py-0.5 font-mono text-[10px] font-semibold text-white">SEV1</span>
              </div>
              <div className="mt-1 text-xs text-[#65646e]">Started 2:14 AM · Commander Marco R. · Team Platform · Bank app-api-gateway</div>
              <div className="mt-4 rounded-xl border border-[#d9cffa] bg-[#fbfaff] p-4 text-xs">
                <div className="font-semibold text-[#6d55bd]">Ask RecallOps AI</div>
                <p className="mt-1 text-[#100f12]">What&apos;s the customer impact?</p>
                <p className="mt-2 text-[#535862]">
                  About 18% of requests in us-east-1 return 503. Hindsight matched INC-2188 (`RB-GW-01`). Fix #1288 is awaiting human sign-off.
                </p>
              </div>
            </div>
          )}

          {active === 'editor' && (
            <div className="rounded-2xl bg-[#100f12] p-6 font-mono text-xs text-[#eaeaea] shadow-xl">
              <div className="text-[#a28ae5]">claude · ~/api-gateway (MCP connected to RecallOps &amp; Hindsight)</div>
              <div className="mt-3 text-[#d9cffa]">&gt; What&apos;s the customer impact of INC-2304?</div>
              <div className="mt-2 text-[#b9b7c4]">⏺ recallops - get_incident (MCP)(incident_id: &quot;INC-2304&quot;)</div>
              <div className="ml-3 text-[#ffc387]">⎿ api-gateway 5xx above 5% · SEV1 · 1,204 subscribers notified</div>
              <div className="mt-2 text-[#b9b7c4]">⏺ hindsight - recall (MCP)(bank_id: &quot;app-api-gateway&quot;)</div>
              <div className="ml-3 text-[#8d6fde]">⎿ RB-GW-01 (100% effectiveness): restore memory to 2Gi</div>
              <div className="mt-3 text-white">
                ⏺ About 18% of requests in us-east-1 return 503. Cause is memory: 512Mi on line 14 of values.yaml, set in #1294.
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
