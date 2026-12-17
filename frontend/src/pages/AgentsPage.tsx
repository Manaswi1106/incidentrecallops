import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { HeroCascade } from '../components/HeroCascade';
import { IncidentJourney } from '../components/IncidentJourney';
import { HindsightUniverse } from '../components/HindsightUniverse';
import { ControlGovernance } from '../components/ControlGovernance';
import { SurfaceShowcase } from '../components/SurfaceShowcase';

interface AgentsPageProps {
  onOpenTriggerModal: () => void;
}

const TESTIMONIALS = [
  {
    quote:
      'Everyone absolutely loves the RecallOps agent. It has made getting context and communicating a lot easier.',
    name: 'Aliaksandr Litvin',
    role: 'Site Reliability Engineer, PandaDoc',
    initials: 'AL',
    warm: false,
  },
  {
    quote:
      'RecallOps AI enables us to get to resolutions faster and maintain our 99.99% availability. It helps—a lot.',
    name: 'Paul Van Liew',
    role: 'Director of Platform Engineering, Motive',
    initials: 'PV',
    warm: true,
  },
  {
    quote:
      "Having all the context, information, and required people in the same place, automatically, really helped us streamline the process to make sure we're not missing something.",
    name: 'Stefan Kolesnikowicz',
    role: 'Principal SRE, Achievers',
    initials: 'SK',
    warm: true,
  },
  {
    quote:
      "The process we've created using RecallOps has made way for a shift in our culture—actively making room for prevention—and that's the real benefit of this tooling.",
    name: 'Colin FitzGerald',
    role: 'Problem & Incident Manager, Webflow',
    initials: 'CF',
    warm: false,
  },
];

export const AgentsPage: React.FC<AgentsPageProps> = ({ onOpenTriggerModal }) => {
  return (
    <div className="ag-page">
      {/* 1. Dawn Hero Section */}
      <section className="bg-dawn-gradient -mt-24 pt-36 pb-20 px-4 sm:px-6 lg:px-8 text-center">
        <div className="mx-auto max-w-5xl">
          <h1 className="mx-auto max-w-4xl text-4xl font-medium tracking-[-0.02em] text-white sm:text-6xl sm:leading-[1.08]">
            On-call agents that take the first response.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-white/90 sm:text-xl">
            Hindsight learns from every incident to power RecallOps agents, so the last outage helps prevent the next one.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/incidents"
              className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-[#100f12] shadow-md hover:bg-[#ebe5ff] transition-colors"
            >
              Open Incident Console <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              onClick={onOpenTriggerModal}
              className="inline-flex items-center gap-2 rounded-full border border-white/40 bg-white/15 px-6 py-3 text-sm font-semibold text-white backdrop-blur-md hover:bg-white/25 transition-colors"
            >
              Simulate Sentry Alert
            </button>
          </div>

          <HeroCascade />
        </div>
      </section>

      {/* 2. Intro Statement */}
      <section className="py-20 px-4 sm:px-6 lg:px-8 text-center bg-white">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-3xl font-medium tracking-tight text-[#100f12] sm:text-5xl leading-[1.12]">
            Agents take the page and do the work. You make the calls.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-[#535862]">
            Agents investigate the alert and keep the incident moving with you, and every incident makes the next one less likely.
          </p>
        </div>
      </section>

      {/* 3. 10-Stage Sticky Incident Lifecycle Journey */}
      <IncidentJourney />

      {/* 4. Customer Proof */}
      <section className="py-20 bg-[#fafafa] border-y border-[#f0f0f0]">
        <div className="mx-auto max-w-[88rem] px-4 sm:px-6 lg:px-8">
          <ul className="grid gap-5 md:grid-cols-2">
            {TESTIMONIALS.map((t) => (
              <li key={t.name}>
                <blockquote className="relative flex h-full flex-col justify-between rounded-3xl border border-[#f0f0f0] bg-white p-8 pt-12 shadow-sm">
                  <span
                    aria-hidden="true"
                    className="absolute left-8 top-6 h-2 w-12 rounded-full"
                    style={{
                      background: t.warm
                        ? 'linear-gradient(135deg, #ffc387, #d9cffa 50%, #8d6fde)'
                        : 'linear-gradient(135deg, #8d6fde, #d9cffa 55%, #ffc387)',
                    }}
                  />
                  <p className="text-lg leading-relaxed text-[#100f12]">{t.quote}</p>
                  <footer className="mt-6 flex items-center gap-3 text-xs text-[#65646e]">
                    <span
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full p-0.5 font-semibold text-white"
                      style={{
                        background: t.warm
                          ? 'linear-gradient(135deg, #f0883e, #8d6fde)'
                          : 'linear-gradient(135deg, #6d55bd, #8d6fde)',
                      }}
                    >
                      <span className="flex h-full w-full items-center justify-center rounded-full bg-white text-[#4a3e8a]">
                        {t.initials}
                      </span>
                    </span>
                    <div>
                      <span className="block text-sm font-semibold text-[#100f12]">{t.name}</span>
                      <span>{t.role}</span>
                    </div>
                  </footer>
                </blockquote>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* 5. Dark Cosmic Hindsight Production Intelligence */}
      <HindsightUniverse />

      {/* 6. Permissions, Approvals & Compliance */}
      <ControlGovernance />

      {/* 7. Multi-surface Showcase */}
      <SurfaceShowcase />

      {/* 8. Bottom Dawn CTA */}
      <section className="bg-cta-dawn py-24 px-4 sm:px-6 lg:px-8 text-center border-t border-[#f0f0f0]">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-3xl font-medium tracking-tight text-[#100f12] sm:text-5xl">
            The more RecallOps is on call, the less you are.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-base text-[#535862]">
            Test the full Sentry → Vectorize Hindsight → Groq AI SRE → Human Approval → Post-Mortem loop right now.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/incidents"
              className="rounded-full bg-[#6d55bd] px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#4a3e8a] transition-colors"
            >
              Open Live Incident Console
            </Link>
            <Link
              to="/hindsight"
              className="rounded-full border border-[#d2d2d5] bg-white px-6 py-3 text-sm font-semibold text-[#100f12] hover:bg-[#f7f5ff] transition-colors"
            >
              Explore Hindsight Memory
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
