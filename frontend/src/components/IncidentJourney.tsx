import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  XCircle,
  Sparkles,
  GitPullRequest,
  Mic,
  ArrowUpRight,
  MessageSquare,
  Bell,
} from 'lucide-react';

interface JourneyStep {
  id: string;
  time: string;
  label: string;
  category: 'Investigate' | 'Run the incident' | 'Prevent';
  agentSteps: number;
  humanDecisions: number;
  mode: 'agents' | 'you';
  statusText: string;
}

const STEPS: JourneyStep[] = [
  { id: 'detect', time: '02:14 AM', label: 'Takes the page', category: 'Investigate', agentSteps: 1, humanDecisions: 0, mode: 'agents', statusText: 'Triggered · Agents working' },
  { id: 'assemble', time: '02:15 AM', label: 'Pages the owner', category: 'Run the incident', agentSteps: 2, humanDecisions: 0, mode: 'agents', statusText: 'Paging · Platform on-call' },
  { id: 'bridge', time: '02:16 AM', label: 'Joins the call', category: 'Run the incident', agentSteps: 3, humanDecisions: 0, mode: 'agents', statusText: 'Scribe recording' },
  { id: 'investigate', time: '02:19 AM', label: 'Finds the cause', category: 'Investigate', agentSteps: 4, humanDecisions: 0, mode: 'agents', statusText: 'High confidence RCA' },
  { id: 'coordinate', time: '02:24 AM', label: 'Keeps it moving', category: 'Run the incident', agentSteps: 5, humanDecisions: 1, mode: 'you', statusText: 'Waiting on your call' },
  { id: 'communicate', time: '02:26 AM', label: 'Drafts updates', category: 'Run the incident', agentSteps: 6, humanDecisions: 2, mode: 'you', statusText: 'Draft ready to send' },
  { id: 'fix', time: '02:31 AM', label: 'Ships the fix', category: 'Investigate', agentSteps: 7, humanDecisions: 3, mode: 'you', statusText: 'PR #1288 ready to merge' },
  { id: 'resolve', time: '02:41 AM', label: 'Checks recovery', category: 'Run the incident', agentSteps: 8, humanDecisions: 4, mode: 'you', statusText: 'Signal healthy · 10m' },
  { id: 'learn', time: 'Day 2', label: 'Drafts the retro', category: 'Prevent', agentSteps: 9, humanDecisions: 5, mode: 'you', statusText: 'Retro ready to publish' },
  { id: 'prevent', time: 'Ongoing', label: 'Follows through', category: 'Prevent', agentSteps: 10, humanDecisions: 6, mode: 'agents', statusText: 'Retained in Hindsight' },
];

export const IncidentJourney: React.FC = () => {
  const [activeIdx, setActiveIdx] = useState(0);
  const [raisedSev1, setRaisedSev1] = useState(false);
  const [commsTab, setCommsTab] = useState<'Status page' | 'Email' | 'SMS' | 'Slack'>('Status page');
  const [commsSent, setCommsSent] = useState(false);
  const [selectedCoder, setSelectedCoder] = useState<'Claude Code' | 'Codex' | 'Cursor' | 'Devin'>('Devin');
  const [prMerged, setPrMerged] = useState(false);
  const [resolved, setResolved] = useState(false);
  const [retroPublished, setRetroPublished] = useState(false);
  const [noteSaved, setNoteSaved] = useState(false);

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    STEPS.forEach((step, idx) => {
      const el = document.getElementById(step.id);
      if (!el) return;
      const obs = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              setActiveIdx(idx);
            }
          });
        },
        { rootMargin: '-30% 0px -50% 0px', threshold: 0.05 }
      );
      obs.observe(el);
      observers.push(obs);
    });
    return () => observers.forEach((o) => o.disconnect());
  }, []);

  const current = STEPS[activeIdx];

  return (
    <section id="ag-journey" className="py-12 sm:py-20 bg-white">
      <div className="mx-auto max-w-[88rem] px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-[16.5rem_minmax(0,1fr)]">
          {/* Left Sticky Rail */}
          <aside className="hidden lg:block">
            <div className="sticky top-24 rounded-3xl border border-[#f0f0f0] bg-white p-5 shadow-[0_0_16px_rgba(16,15,18,0.06)]">
              <div className="flex items-center justify-between font-mono text-xs text-[#65646e]">
                <span>INC-2304</span>
                <span className="rounded bg-[#fdf2eb] px-2 py-0.5 font-semibold text-[#b45309]">
                  {raisedSev1 ? 'SEV1' : 'SEV2'}
                </span>
              </div>

              <div className="mt-2 font-mono text-3xl font-medium tracking-tight text-[#6d55bd]">
                {current.time}
              </div>

              <div className="mt-3 flex flex-col gap-1.5">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#100f12] px-2.5 py-0.5 text-xs font-medium text-white">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      current.mode === 'agents' ? 'bg-[#8d6fde] animate-pulse' : 'bg-[#f0883e]'
                    }`}
                    aria-hidden="true"
                  />
                  {current.statusText}
                </span>
              </div>

              <ol className="mt-5 space-y-1 border-t border-[#f0f0f0] pt-4">
                {STEPS.map((st, idx) => {
                  const done = idx < activeIdx;
                  const now = idx === activeIdx;
                  return (
                    <li key={st.id} className="relative">
                      {idx < STEPS.length - 1 && (
                        <span
                          aria-hidden="true"
                          className={`absolute left-[5px] top-5 h-4 w-[2px] ${
                            done ? 'bg-[#d9cffa]' : 'bg-[#f0f0f0]'
                          }`}
                        />
                      )}
                      <a
                        href={`#${st.id}`}
                        onClick={() => setActiveIdx(idx)}
                        className={`grid grid-cols-[12px_4.6rem_1fr] items-center gap-2 rounded-lg py-1 text-xs transition-colors ${
                          now
                            ? 'font-semibold text-[#100f12]'
                            : done
                            ? 'text-[#535862]'
                            : 'text-[#65646e] hover:text-[#100f12]'
                        }`}
                      >
                        <span
                          className={`h-3 w-3 rounded-full border-2 ${
                            now
                              ? 'border-[#6d55bd] bg-white ring-4 ring-[#ebe5ff]'
                              : done
                              ? 'border-[#6d55bd] bg-[#6d55bd]'
                              : 'border-[#d2d2d5] bg-white'
                          }`}
                        />
                        <span className="font-mono text-[11px]">{st.time}</span>
                        <span className="truncate">{st.label}</span>
                      </a>
                    </li>
                  );
                })}
              </ol>

              <div className="mt-5 flex items-center justify-between border-t border-[#f0f0f0] pt-3 text-xs text-[#65646e]">
                <span>
                  Agents <strong className="font-semibold text-[#100f12]">{current.agentSteps} {current.agentSteps === 1 ? 'step' : 'steps'}</strong>
                </span>
                <span>
                  You <strong className="font-semibold text-[#100f12]">{current.humanDecisions} {current.humanDecisions === 1 ? 'decision' : 'decisions'}</strong>
                </span>
              </div>
            </div>
          </aside>

          {/* Right Column: 10 Lifecycle Stages */}
          <div className="divide-y divide-[#f0f0f0]">
            {/* 1. #detect */}
            <article id="detect" className="pb-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Investigate</span>
                <span className="font-mono text-xs text-[#65646e]">02:14 AM · Takes the page</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                RecallOps is paged first, and it&apos;s already investigating.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                AI SRE starts investigating the moment an alert fires. It combines a real-time service catalog,
                your <strong>Vectorize Hindsight</strong> incident history, and live Sentry telemetry to find the probable root cause, with a confidence level.
              </p>

              <div className="mt-6 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7">
                <div className="grid gap-5 md:grid-cols-[1.2fr_0.8fr]">
                  <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4 shadow-sm">
                    <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2.5 text-xs">
                      <span className="font-mono font-semibold text-[#100f12]">#inc-2304-api-gateway-5xx</span>
                      <span className="text-[#65646e]">RecallOps APP · 2:14 AM</span>
                    </div>
                    <div className="mt-3 rounded-xl border-l-4 border-[#c62424] bg-[#fafafa] p-3">
                      <div className="text-sm font-semibold text-[#100f12]">api-gateway 5xx rate above 5%</div>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium text-[#535862]">
                        <span className="rounded-md bg-white border border-[#f0f0f0] px-2 py-1">Update</span>
                        <span className="rounded-md bg-white border border-[#f0f0f0] px-2 py-1">Action Items</span>
                        <span className="rounded-md bg-white border border-[#f0f0f0] px-2 py-1">Assign Roles</span>
                        <span className="rounded-md bg-white border border-[#f0f0f0] px-2 py-1">Escalate</span>
                      </div>
                    </div>
                    <div className="mt-4 space-y-2 text-xs text-[#535862]">
                      <div className="font-semibold text-[#6d55bd]">Investigating… Here&apos;s what I&apos;ve checked:</div>
                      <ul className="space-y-1.5">
                        <li className="flex items-center justify-between rounded-lg bg-[#f7f5ff] px-3 py-1.5">
                          <span>Matched the alert to api-gateway in Catalog</span>
                          <span className="font-mono text-[#6d55bd]">0.4s</span>
                        </li>
                        <li className="flex items-center justify-between rounded-lg bg-[#f7f5ff] px-3 py-1.5">
                          <span>Pulled 4 Sentry alerts that fired with it</span>
                          <span className="font-mono text-[#6d55bd]">1.1s</span>
                        </li>
                        <li className="flex items-center justify-between rounded-lg bg-[#f7f5ff] px-3 py-1.5">
                          <span>Found deploy #1294 to api-gateway at 2:09 AM</span>
                          <span className="font-mono text-[#6d55bd]">1.8s</span>
                        </li>
                        <li className="flex items-center justify-between rounded-lg bg-[#ebe5ff] px-3 py-1.5 font-medium text-[#4a3e8a]">
                          <span>Recalled 3 years of incidents via Hindsight</span>
                          <span className="font-mono">2.3s</span>
                        </li>
                      </ul>
                    </div>
                  </div>

                  {/* Floating Hindsight Related Incidents Card */}
                  <div className="rounded-2xl border border-[#d9cffa] bg-white p-4 shadow-md self-start">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-[#6d55bd]">
                        Hindsight Recall · app-api-gateway
                      </span>
                      <Sparkles className="h-4 w-4 text-[#6d55bd]" aria-hidden="true" />
                    </div>
                    <p className="mt-1 text-xs text-[#65646e]">Related historical incidents</p>
                    <ul className="mt-3 space-y-2 text-xs">
                      <li className="flex items-center justify-between rounded-xl bg-[#fbfaff] p-2.5 border border-[#f0f0f0]">
                        <span className="font-medium text-[#100f12]">api-gateway OOMKilled after limit cut</span>
                        <span className="font-mono text-[#65646e]">Mar 3</span>
                      </li>
                      <li className="flex items-center justify-between rounded-xl bg-[#fbfaff] p-2.5 border border-[#f0f0f0]">
                        <span className="font-medium text-[#100f12]">Node memory evictions</span>
                        <span className="font-mono text-[#65646e]">Jan 18</span>
                      </li>
                      <li className="flex items-center justify-between rounded-xl bg-[#fbfaff] p-2.5 border border-[#f0f0f0]">
                        <span className="font-medium text-[#100f12]">Gateway 503s in EU region</span>
                        <span className="font-mono text-[#65646e]">Nov 9</span>
                      </li>
                    </ul>
                    <div className="mt-3 rounded-xl bg-[#ebe5ff]/70 px-3 py-2 text-xs font-medium text-[#4a3e8a]">
                      Fixed last time by restoring the memory limit (RB-GW-01)
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* 2. #assemble */}
            <article id="assemble" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Run the incident</span>
                <span className="font-mono text-xs text-[#65646e]">02:15 AM · Pages the owner</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                You wake up to an investigation, not just alerts.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                RecallOps pages the service owner, opens the incident channel, and pulls in the right people,
                each with an AI summary of what&apos;s broken. When a responder is stretched thin, it suggests who can cover their next shift.
              </p>

              <div className="mt-6 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7">
                <div className="grid gap-5 md:grid-cols-2 items-center">
                  <ul className="space-y-2.5 text-sm">
                    <li className="flex items-center gap-2.5 rounded-2xl border border-[#f0f0f0] bg-white px-4 py-3">
                      <Bell className="h-4 w-4 text-[#6d55bd]" aria-hidden="true" />
                      <span>Paging <strong>Dana K.</strong> · Platform primary</span>
                    </li>
                    <li className="flex items-center gap-2.5 rounded-2xl border border-[#f0f0f0] bg-white px-4 py-3">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      <span>Owner found in Catalog: <strong>Platform</strong> · Opened <code className="font-mono text-xs">#inc-2304-api-gateway-5xx</code></span>
                    </li>
                    <li className="flex items-center gap-2.5 rounded-2xl border border-[#f5d7c4] bg-[#fdf2eb] px-4 py-3 text-xs text-[#9a3412]">
                      <span>Dana&apos;s been paged 4 nights running. <strong>Sam L.</strong> can cover Thursday.</span>
                    </li>
                  </ul>

                  {/* Mobile alert mockup */}
                  <div className="mx-auto w-full max-w-sm rounded-[2rem] border-4 border-[#100f12] bg-white p-4 shadow-xl">
                    <div className="flex items-center justify-between text-[11px] font-mono text-[#65646e]">
                      <span>2:15 AM</span>
                      <span className="rounded-full bg-[#c62424] px-2 py-0.5 text-[10px] font-semibold text-white">Critical</span>
                    </div>
                    <div className="mt-2 text-sm font-semibold text-[#100f12]">
                      api-gateway 5xx rate above 5% [PRODUCTION]
                    </div>
                    <div className="mt-1 text-xs text-emerald-700 font-medium">✓ Acknowledged 2:15 AM · Dana K.</div>
                    <div className="mt-3 rounded-xl bg-[#f7f5ff] p-3 text-xs leading-relaxed text-[#4a3e8a]">
                      <div className="font-semibold mb-1">Summary Generated 2:15 AM</div>
                      api-gateway 5xx passed 5% at 2:11 AM, two minutes after deploy #1294. Pods are OOMKilled and 18% of requests in us-east-1 return 503.
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-[#6d55bd] font-medium">
                      <span>INC-2304 · Platform</span>
                      <span className="inline-flex items-center gap-0.5">See in Sentry <ArrowUpRight className="h-3 w-3" /></span>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* 3. #bridge */}
            <article id="bridge" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Run the incident</span>
                <span className="font-mono text-xs text-[#65646e]">02:16 AM · Joins the call</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                Scribe is on the call, ready to capture every decision.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                Scribe joins every incident call, transcribes it live, and logs decisions and action items to the timeline.
                Nobody takes notes, and nobody falls behind.
              </p>

              <div className="mt-6 grid gap-4 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7 md:grid-cols-2">
                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4">
                  <div className="flex items-center justify-between border-b border-[#f0f0f0] pb-2.5">
                    <span className="text-xs font-semibold text-[#100f12] flex items-center gap-1.5">
                      <Mic className="h-3.5 w-3.5 text-[#c62424]" /> Live transcript
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-[#c62424]">
                      Recording in Progress
                    </span>
                  </div>
                  <div className="mt-3 space-y-2.5 text-xs">
                    <p><strong className="text-[#100f12]">Dana:</strong> Pods started OOMKilling right after the 2:09 deploy.</p>
                    <p><strong className="text-[#100f12]">Marco:</strong> Let&apos;s freeze deploys on api-gateway until we know more.</p>
                    <div className="rounded-lg bg-[#ebe5ff] px-2.5 py-1.5 font-medium text-[#4a3e8a]">
                      Decision captured: Deploy freeze on api-gateway
                    </div>
                    <p><strong className="text-[#100f12]">Priya:</strong> I&apos;ll check whether EU traffic is affected.</p>
                    <div className="rounded-lg bg-[#fdf2eb] px-2.5 py-1.5 font-medium text-[#9a3412]">
                      Action item: Priya S. · confirm EU impact
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4">
                  <div className="border-b border-[#f0f0f0] pb-2.5 text-xs font-semibold text-[#100f12]">
                    Incident Timeline
                  </div>
                  <ul className="mt-3 space-y-2 text-xs text-[#535862]">
                    <li className="flex gap-3"><span className="font-mono text-[#6d55bd]">2:14:02</span><span>Incident channel created</span></li>
                    <li className="flex gap-3"><span className="font-mono text-[#6d55bd]">2:15:31</span><span>Dana K. acknowledged</span></li>
                    <li className="flex gap-3"><span className="font-mono text-[#6d55bd]">2:16:03</span><span>Response bridge started</span></li>
                    <li className="flex gap-3"><span className="font-mono text-[#6d55bd]">2:17:40</span><span className="font-medium text-[#100f12]">Decision: deploy freeze on api-gateway</span></li>
                    <li className="flex gap-3"><span className="font-mono text-[#6d55bd]">2:18:12</span><span>Action item assigned to Priya S.</span></li>
                  </ul>
                </div>
              </div>
            </article>

            {/* 4. #investigate */}
            <article id="investigate" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Investigate</span>
                <span className="font-mono text-xs text-[#65646e]">02:19 AM · Finds the cause</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                Root cause, the evidence and the suggested fix.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                AI SRE tests hypotheses in parallel across your observability, code, and Hindsight memory.
                It shows the evidence, rules out what doesn&apos;t fit, and suggests a fix with a confidence level. No evidence, no guess.
              </p>

              <div className="mt-6 grid gap-5 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7 md:grid-cols-2">
                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#100f12] mb-3">
                    <span>AI SRE · testing 5 hypotheses in parallel</span>
                    <span className="font-mono text-[#65646e]">41 queries · 4 tools</span>
                  </div>
                  <ul className="space-y-2 text-xs">
                    <li className="flex items-center justify-between rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-emerald-900 font-medium">
                      <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Deploy #1294 cut the memory limit</span>
                      <span>Confirmed</span>
                    </li>
                    {['Node memory pressure', 'auth-service latency', 'Traffic spike in us-east-1', 'Feature flag gateway_http3'].map((h) => (
                      <li key={h} className="flex items-center justify-between rounded-xl bg-[#fafafa] border border-[#f0f0f0] px-3 py-2 text-[#65646e]">
                        <span className="flex items-center gap-2"><XCircle className="h-4 w-4 text-[#d2d2d5]" /> {h}</span>
                        <span>Ruled out</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-2xl border border-[#d9cffa] bg-white p-4 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#100f12]">Root Cause Analysis</span>
                      <span className="rounded-full bg-[#ebe5ff] px-2.5 py-0.5 text-xs font-semibold text-[#4a3e8a]">
                        Confidence: High
                      </span>
                    </div>
                    <ul className="mt-3 space-y-1.5 text-xs text-[#535862] list-disc pl-4">
                      <li>Deploy #1294 cut api-gateway&apos;s memory limit from 2Gi to 512Mi.</li>
                      <li>Peak usage is 1.4Gi, so containers hit 512Mi and are OOMKilled.</li>
                      <li>31 restarts in 8 minutes, exit code 137 (OOMKilled).</li>
                    </ul>
                  </div>
                  <div className="mt-4 space-y-2 border-t border-[#f0f0f0] pt-3">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#65646e]">Suggestions</div>
                    <div className="flex items-center justify-between rounded-xl bg-[#f7f5ff] px-3 py-2 text-xs">
                      <span className="font-medium text-[#100f12]">Restore memory limit to 2Gi in values.yaml</span>
                      <span className="font-semibold text-[#6d55bd]">RB-GW-01</span>
                    </div>
                    <div className="flex items-center justify-between rounded-xl bg-[#fafafa] px-3 py-2 text-xs text-[#65646e]">
                      <span>Roll back api-gateway to v4.18.2</span>
                      <span>Alternative</span>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* 5. #coordinate */}
            <article id="coordinate" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Run the incident</span>
                <span className="font-mono text-xs text-[#65646e]">02:24 AM · Keeps it moving</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                An AI teammate that keeps the incident moving.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                It listens in, suggests the next step before anyone asks, and acts only when you say yes.
                Anyone can ask <code className="font-mono text-sm text-[#6d55bd]">@RecallOps</code> for a catch-up, an owner, or the latest theory.
              </p>

              <div className="mt-6 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7">
                <div className="mx-auto max-w-2xl rounded-2xl border border-[#f0f0f0] bg-white p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#ebe5ff] text-xs font-bold text-[#4a3e8a]">MR</span>
                    <div className="text-xs">
                      <div className="font-semibold text-[#100f12]">Marco R. <span className="font-normal text-[#65646e]">2:23 AM</span></div>
                      <p className="mt-0.5 text-[#535862]">
                        <span className="rounded bg-[#f7f5ff] px-1 py-0.5 font-mono text-[#6d55bd]">@RecallOps</span> catch me up. Who&apos;s on call for edge?
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#6d55bd] text-xs font-bold text-white">RO</span>
                    <div className="text-xs leading-relaxed text-[#535862]">
                      <div className="font-semibold text-[#100f12]">RecallOps AI <span className="font-normal text-[#65646e]">2:23 AM</span></div>
                      <p className="mt-0.5">
                        18% of us-east-1 requests return 503 after deploy #1294 cut the memory limit to 512Mi. Edge on-call is Sam L. I&apos;ve added Sam to the channel.
                      </p>
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#f5d7c4] bg-[#fdf2eb] p-3.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#9a3412]">Proactive suggestion · 2:24 AM</span>
                      {raisedSev1 ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 font-medium text-emerald-700 border border-emerald-200">
                          <Check className="h-3 w-3" /> Raised by Marco R.
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setRaisedSev1(true)}
                          className="rounded-full bg-[#100f12] px-3 py-1 font-semibold text-white hover:bg-[#302650]"
                        >
                          Raise to SEV1
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-[#7c2d12]">
                      I noticed 5xx climbing in eu-west-1 as #1294 rolled out, so impact is wider than SEV2.
                    </p>
                  </div>
                </div>
              </div>
            </article>

            {/* 6. #communicate */}
            <article id="communicate" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Run the incident</span>
                <span className="font-mono text-xs text-[#65646e]">02:26 AM · Drafts updates</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                Every update drafted automatically. You hit send.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                RecallOps drafts every update for every audience: your status page, customers, and leadership. Edit it or don&apos;t. One click sends it everywhere.
              </p>

              <div className="mt-6 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7">
                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] pb-3">
                    <div className="flex gap-1.5">
                      {(['Status page', 'Email', 'SMS', 'Slack'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setCommsTab(t)}
                          className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                            commsTab === t ? 'bg-[#6d55bd] text-white' : 'bg-[#f7f5ff] text-[#535862]'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    {commsSent ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
                        <Check className="h-3.5 w-3.5" /> Sent everywhere by Marco R.
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCommsSent(true)}
                        className="rounded-full bg-[#6d55bd] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#4a3e8a]"
                      >
                        Send update
                      </button>
                    )}
                  </div>
                  <p className="mt-4 rounded-xl bg-[#fafafa] p-3.5 text-sm text-[#100f12]">
                    [{commsTab}] Some API requests are returning errors. We&apos;ve found the cause (memory regression in deploy #1294) and a fix is on the way. Next update in 30 minutes.
                  </p>
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-[#65646e]">
                    <div className="rounded-xl border border-[#f0f0f0] p-2.5"><strong className="block text-[#100f12]">Status page</strong>API · Degraded</div>
                    <div className="rounded-xl border border-[#f0f0f0] p-2.5"><strong className="block text-[#100f12]">Customers</strong>1,204 subscribers</div>
                    <div className="rounded-xl border border-[#f0f0f0] p-2.5"><strong className="block text-[#100f12]">Leadership</strong>Impact & ETA</div>
                    <div className="rounded-xl border border-[#f0f0f0] p-2.5"><strong className="block text-[#100f12]">Slack</strong>#leadership-incidents</div>
                  </div>
                </div>
              </div>
            </article>

            {/* 7. #fix */}
            <article id="fix" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Investigate</span>
                <span className="font-mono text-xs text-[#65646e]">02:31 AM · Ships the fix</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                The fix arrives as a pull request, ready to merge.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                AI SRE hands its Hindsight-verified fix to Claude Code, Codex, Cursor, or Devin and gets back a pull request on the right repository, linked to the incident.
              </p>

              <div className="mt-6 grid gap-5 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7 md:grid-cols-2">
                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-4">
                  <div className="text-xs font-semibold text-[#100f12]">Send to your coding agent</div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {(['Claude Code', 'Codex', 'Cursor', 'Devin'] as const).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setSelectedCoder(c)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                          selectedCoder === c
                            ? 'border-[#6d55bd] bg-[#f7f5ff] text-[#4a3e8a]'
                            : 'border-[#f0f0f0] text-[#535862]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                  <pre className="mt-3 overflow-x-auto rounded-xl bg-[#100f12] p-3 font-mono text-[11px] text-[#eaeaea]">
{`# deploy/api-gateway/values.yaml
resources:
  limits:
-   memory: 512Mi
+   memory: 2Gi`}
                  </pre>
                </div>

                <div className="rounded-2xl border border-[#d9cffa] bg-white p-4 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#100f12]">
                        <GitPullRequest className="h-4 w-4 text-[#6d55bd]" />
                        Restore api-gateway memory limit to 2Gi #1288
                      </span>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        prMerged ? 'bg-[#ebe5ff] text-[#4a3e8a]' : 'bg-emerald-50 text-emerald-700'
                      }`}>
                        {prMerged ? 'Merged' : 'Open'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-[#65646e]">
                      {selectedCoder} wants to merge 1 commit · Drafted from RecallOps AI SRE · INC-2304
                    </p>
                    <ul className="mt-3 space-y-1.5 text-xs text-emerald-700">
                      <li className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5" /> CI / test-suite passed</li>
                      <li className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5" /> CI / helm-diff passed</li>
                      <li className="flex items-center gap-1.5 text-[#6d55bd]"><Sparkles className="h-3.5 w-3.5" /> Verified against Hindsight RB-GW-01</li>
                    </ul>
                  </div>

                  <div className="mt-4 pt-3 border-t border-[#f0f0f0]">
                    {prMerged ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <Check className="h-4 w-4" /> Merged by Dana K.
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setPrMerged(true)}
                        className="w-full rounded-full bg-[#100f12] py-2 text-xs font-semibold text-white hover:bg-[#302650]"
                      >
                        Merge pull request
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </article>

            {/* 8. #resolve */}
            <article id="resolve" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Run the incident</span>
                <span className="font-mono text-xs text-[#65646e]">02:41 AM · Checks recovery</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                Resolved, with nothing left hanging.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                RecallOps confirms recovery on the Sentry signal that fired, writes the resolution summary, and flags loose ends before anyone logs off.
              </p>

              <div className="mt-6 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7">
                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-[#100f12]">api-gateway 5xx rate</div>
                      <div className="text-xs text-emerald-700 font-medium">
                        Back under 0.1% since 2:40 AM · Same signal that fired, now healthy for 10 minutes
                      </div>
                    </div>
                    {resolved ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
                        <Check className="h-3.5 w-3.5" /> Resolved by Marco R.
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setResolved(true)}
                        className="rounded-full bg-[#6d55bd] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#4a3e8a]"
                      >
                        Mark resolved
                      </button>
                    )}
                  </div>
                  <div className="mt-4 rounded-xl bg-[#fafafa] p-3.5 text-xs text-[#535862]">
                    <div className="font-semibold text-[#100f12] mb-1">Resolution summary · draft</div>
                    Restored the api-gateway limit to 2Gi in #1288 at 2:36 AM. All pods Ready by 2:40 AM. Customer impact lasted 29 minutes, mostly in us-east-1.
                  </div>
                  <div className="mt-3 grid sm:grid-cols-2 gap-2 text-xs">
                    <div className="rounded-xl border border-[#f5d7c4] bg-[#fdf2eb] px-3 py-2 text-[#9a3412]">
                      <strong>Open:</strong> Priya offered to confirm EU impact.
                    </div>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-emerald-800">
                      <strong>Done:</strong> Deploy freeze on api-gateway lifted.
                    </div>
                  </div>
                </div>
              </div>
            </article>

            {/* 9. #learn */}
            <article id="learn" className="py-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Prevent</span>
                <span className="font-mono text-xs text-[#65646e]">Day 2 · Drafts the retro</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                The retrospective is drafted for you, with all the context.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                RecallOps drafts the retrospective from the channel, the timeline, and Scribe&apos;s transcript, with every section sourced. Hours of writing become minutes of review.
              </p>

              <div className="mt-6 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7">
                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] pb-3">
                    <div className="text-xs text-[#65646e]">
                      Incidents › api-gateway 5xx (INC-2304) › <strong className="text-[#100f12]">Retrospective</strong>
                    </div>
                    {retroPublished ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
                        <Check className="h-3.5 w-3.5" /> Published by Dana K.
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setRetroPublished(true)}
                        className="rounded-full bg-[#6d55bd] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#4a3e8a]"
                      >
                        Publish
                      </button>
                    )}
                  </div>
                  <div className="grid gap-3 md:grid-cols-2 text-xs">
                    <div className="rounded-xl bg-[#fbfaff] p-3.5 border border-[#f0f0f0]">
                      <div className="font-semibold text-[#100f12] mb-1">Summary · 4 sources</div>
                      <p className="text-[#535862]">
                        Deploy #1294 cut api-gateway memory limit from 2Gi to 512Mi; pods OOMKilled and 18% of us-east-1 requests returned 503 for 29 minutes.
                      </p>
                    </div>
                    <div className="rounded-xl bg-[#fbfaff] p-3.5 border border-[#f0f0f0]">
                      <div className="font-semibold text-[#100f12] mb-1">Contributing factors · Scribe transcript</div>
                      <p className="text-[#535862]">
                        Limits were set from average, not peak memory. Shipped unreviewed in a 14-service PR.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className="rounded-lg bg-[#ebe5ff] px-3 py-1.5 font-mono text-[#4a3e8a]">PLAT-412 · Fail CI when memory limit &lt; peak</span>
                    <span className="rounded-lg bg-[#ebe5ff] px-3 py-1.5 font-mono text-[#4a3e8a]">PLAT-413 · Require Platform review for limit changes</span>
                  </div>
                </div>
              </div>
            </article>

            {/* 10. #prevent */}
            <article id="prevent" className="pt-16 scroll-mt-24">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#f7f5ff] px-3 py-1 text-xs font-medium text-[#6d55bd]">Prevent</span>
                <span className="font-mono text-xs text-[#65646e]">Ongoing · Follows through</span>
              </div>
              <h3 className="mt-4 text-3xl font-medium tracking-tight text-[#100f12]">
                The agents keep working after the incident closes.
              </h3>
              <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#535862]">
                What helped becomes a persistent <strong>Vectorize Hindsight</strong> memory the next investigation starts from.
                Follow-ups sync cleanly, and patterns across incidents show what keeps breaking.
              </p>

              <div className="mt-6 grid gap-5 rounded-3xl border border-[#f0f0f0] bg-[#fbfaff] p-5 sm:p-7 md:grid-cols-2">
                <div className="rounded-2xl border border-[#d9cffa] bg-white p-5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#6d55bd]">
                    Hindsight Retain · from INC-2304
                  </div>
                  <p className="mt-2 text-sm text-[#100f12] leading-relaxed">
                    &ldquo;api-gateway is OOMKilled under load whenever its memory limit is below 1.5Gi. Check the limit first when gateway 5xx spikes after a deploy.&rdquo;
                  </p>
                  <div className="mt-3 text-xs text-[#65646e]">
                    Evidence: INC-2304, INC-2188 · Proposed by AI SRE
                  </div>
                  <div className="mt-4">
                    {noteSaved ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200">
                        <Check className="h-3.5 w-3.5" /> Retained to Hindsight bank
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setNoteSaved(true)}
                        className="rounded-full bg-[#6d55bd] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#4a3e8a]"
                      >
                        Save memory to Hindsight
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-[#f0f0f0] bg-white p-5 space-y-3">
                  <div className="text-xs font-semibold text-[#100f12]">Proactive intelligence</div>
                  <div className="rounded-xl bg-[#f7f5ff] p-3 text-xs text-[#4a3e8a]">
                    <strong>Nudged:</strong> Reminded Priya S. that PLAT-412 is due Friday
                  </div>
                  <div className="rounded-xl bg-[#fdf2eb] p-3 text-xs text-[#9a3412]">
                    <strong>Pattern detected:</strong> Memory limits set below peak are behind 7 of the last 10 OOMKill incidents.
                  </div>
                  <Link
                    to="/incidents"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#6d55bd] hover:underline pt-1"
                  >
                    Try the live incident workflow in the Console <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </article>
          </div>
        </div>
      </div>
    </section>
  );
};
