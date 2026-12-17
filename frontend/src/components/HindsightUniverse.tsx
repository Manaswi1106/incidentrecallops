import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BrainCircuit, Database, GitBranch, Layers, Activity, FileText, Terminal, Sparkles } from 'lucide-react';

const INPUTS = [
  { label: 'Catalog', sub: 'Services & ownership', icon: Layers },
  { label: 'Sentry, Datadog, ...', sub: 'Infra and telemetry', icon: Activity },
  { label: 'Scribe', sub: 'Live call decisions', icon: FileText },
  { label: 'On-Call', sub: 'Schedules & rotations', icon: Terminal },
  { label: 'Incident history', sub: 'Resolved & failed paths', icon: Database },
  { label: 'Retrospectives', sub: 'Post-mortem lessons', icon: Sparkles },
  { label: 'Code and repos', sub: 'Deploys & helm diffs', icon: GitBranch },
];

const OUTPUTS = [
  'Alert grouping',
  'Probable root cause',
  'Suggested fixes',
  'Escalations',
  'Status page updates',
  'Suggested actions',
  'Action items',
  'Insights',
  'Patterns',
];

export const HindsightUniverse: React.FC = () => {
  return (
    <section
      id="hindsight-engine"
      className="bg-hindsight-night bg-starfield relative overflow-hidden py-24 text-white"
    >
      <div className="mx-auto max-w-[88rem] px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center rounded-xl bg-white/10 px-3.5 py-1.5 text-xs font-medium text-[#ebe5ff] border border-white/15">
            The power of Hindsight
          </span>
          <h2 className="mt-4 text-3xl font-medium tracking-tight text-white sm:text-5xl">
            Production intelligence that fuels every decision.
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-[#eaeaea]/85">
            Vectorize Hindsight is the persistent memory engine that knows your environment, built from your tools,
            incident history, and the way you work. It&apos;s codified responder intuition that gets smarter every
            time an incident is resolved.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href="#detect"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white hover:bg-white/15 transition-colors"
            >
              Investigate <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <a
              href="#coordinate"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white hover:bg-white/15 transition-colors"
            >
              Run the incident <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <a
              href="#prevent"
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white hover:bg-white/15 transition-colors"
            >
              Prevent <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>

        {/* 3-Column Neural Data Flow Diagram */}
        <div className="mt-14 grid items-center gap-8 lg:grid-cols-[1fr_auto_1fr]">
          {/* Inputs */}
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
            {INPUTS.map((inp) => {
              const Icon = inp.icon;
              return (
                <div
                  key={inp.label}
                  className="flex items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3 backdrop-blur-md transition-colors hover:border-[#8d6fde]/50 hover:bg-white/[0.1]"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#6d55bd]/30 text-[#d9cffa]">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="text-sm font-medium text-white">{inp.label}</div>
                    <div className="text-xs text-[#b9b7c4]">{inp.sub}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Center Vectorize Hindsight Orb */}
          <div className="flex flex-col items-center justify-center px-4 py-6">
            <div className="relative flex h-56 w-56 items-center justify-center rounded-full border border-[#a28ae5]/40 bg-gradient-to-br from-[#6d55bd]/45 via-[#302650]/80 to-[#100d1d] shadow-[0_0_64px_rgba(141,111,222,0.45)]">
              <div className="absolute inset-3 rounded-full border border-dashed border-[#d9cffa]/30 animate-[spin_28s_linear_infinite]" />
              <div className="relative z-10 text-center px-4">
                <div className="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#8d6fde]/30 border border-[#d9cffa]/40">
                  <BrainCircuit className="h-6 w-6 text-[#ebe5ff]" aria-hidden="true" />
                </div>
                <div className="text-xs font-mono uppercase tracking-widest text-[#d9cffa]">
                  Vectorize
                </div>
                <div className="text-xl font-semibold text-white">Hindsight</div>
                <div className="mt-2 flex flex-wrap justify-center gap-1 text-[10px] font-mono text-[#ffc387]">
                  <span className="rounded bg-white/10 px-1.5 py-0.5">Retain</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5">Recall</span>
                  <span className="rounded bg-white/10 px-1.5 py-0.5">Reflect</span>
                </div>
              </div>
            </div>
            <p className="mt-4 max-w-[16rem] text-center text-xs text-[#d9cffa]/80">
              Isolated Memory Banks per connected application · TEMPR 4-way RRF retrieval
            </p>
          </div>

          {/* Outputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 gap-2.5">
            {OUTPUTS.map((out) => (
              <div
                key={out}
                className="flex items-center gap-2.5 rounded-2xl border border-white/12 bg-white/[0.06] px-4 py-3 text-sm font-medium text-white backdrop-blur-md transition-colors hover:border-[#ffc387]/50"
              >
                <span className="h-2 w-2 shrink-0 rounded-full bg-[#8d6fde]" aria-hidden="true" />
                <span>{out}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 text-center">
          <Link
            to="/hindsight"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#ebe5ff] hover:text-white underline underline-offset-4"
          >
            How Hindsight learns from every incident <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
};
