import React from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from './BrandLogo';

export const Footer: React.FC = () => {
  return (
    <footer className="bg-[#100d1d] text-[#eaeaea] border-t border-white/10">
      <div className="mx-auto max-w-[88rem] px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid gap-12 lg:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]">
          <div>
            <BrandLogo light />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-[#a8a6b3]">
              On-call AI agents powered by Vectorize Hindsight, Groq reasoning, and Sentry telemetry.
              Every resolved outage makes the next response faster.
            </p>
            <div className="mt-6 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-[#d9cffa]">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              All systems operational
            </div>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Product</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#b9b7c4]">
              <li><Link to="/" className="hover:text-white transition-colors">AI Agents</Link></li>
              <li><Link to="/ai-sre" className="hover:text-white transition-colors">AI SRE</Link></li>
              <li><Link to="/incidents" className="hover:text-white transition-colors">Incident Command</Link></li>
              <li><Link to="/retrospectives" className="hover:text-white transition-colors">Retrospectives</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Platform</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#b9b7c4]">
              <li><Link to="/hindsight" className="hover:text-white transition-colors">Vectorize Hindsight</Link></li>
              <li><Link to="/integrations" className="hover:text-white transition-colors">Sentry Integration</Link></li>
              <li><Link to="/integrations" className="hover:text-white transition-colors">Groq LLM Reasoning</Link></li>
              <li><Link to="/hindsight" className="hover:text-white transition-colors">Runbook Memory</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Capabilities</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#b9b7c4]">
              <li><Link to="/incidents" className="hover:text-white transition-colors">Human Approval Gates</Link></li>
              <li><Link to="/hindsight" className="hover:text-white transition-colors">Retain / Recall / Reflect</Link></li>
              <li><Link to="/retrospectives" className="hover:text-white transition-colors">Post-Mortem Learning</Link></li>
              <li><Link to="/ai-sre" className="hover:text-white transition-colors">Hypothesis Testing</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-white">Resources</h2>
            <ul className="mt-4 space-y-2.5 text-sm text-[#b9b7c4]">
              <li>
                <a href="https://hindsight.vectorize.io/" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">
                  Hindsight Docs ↗
                </a>
              </li>
              <li>
                <a href="https://github.com/vectorize-io/hindsight" target="_blank" rel="noreferrer" className="hover:text-white transition-colors">
                  Hindsight GitHub ↗
                </a>
              </li>
              <li><Link to="/integrations" className="hover:text-white transition-colors">Webhook Setup</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-8 text-xs text-[#8f8d9c] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} RecallOps AI. Built with Vectorize Hindsight, Groq & Sentry.</p>
          <p>Human-in-the-loop required for all consequential recovery actions.</p>
        </div>
      </div>
    </footer>
  );
};
