import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, BrainCircuit, PhoneCall, Mic, MessageSquare, GitPullRequest } from 'lucide-react';

export const HeroCascade: React.FC = () => {
  const [statusSent, setStatusSent] = useState(false);
  const [prMerged, setPrMerged] = useState(false);

  const cards = [
    {
      id: 'ai-sre',
      actor: 'AI SRE',
      icon: <BrainCircuit className="h-4 w-4 text-[#6d55bd]" aria-hidden="true" />,
      body: 'Root cause found: deploy #1294 cut the api-gateway memory limit to 512Mi',
      badge: (
        <span className="inline-flex items-center gap-1 rounded-full bg-[#ebe5ff] px-2.5 py-1 text-xs font-medium text-[#4a3e8a]">
          High confidence
        </span>
      ),
    },
    {
      id: 'on-call',
      actor: 'On-Call',
      icon: <PhoneCall className="h-4 w-4 text-[#6d55bd]" aria-hidden="true" />,
      body: 'Paged Dana K., Platform on-call, owner of api-gateway in Catalog',
      badge: (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
          Acknowledged
        </span>
      ),
    },
    {
      id: 'scribe',
      actor: 'Scribe',
      icon: <Mic className="h-4 w-4 text-[#f0883e]" aria-hidden="true" />,
      body: 'On the call, writing decisions and action items to the timeline',
      badge: (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#fdf2eb] px-2.5 py-1 text-xs font-medium text-[#b45309] border border-[#f5d7c4]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#c62424] animate-pulse" aria-hidden="true" />
          Recording
        </span>
      ),
    },
  ];

  return (
    <div className="mx-auto mt-10 max-w-3xl space-y-2.5">
      {cards.map((card, idx) => (
        <motion.div
          key={card.id}
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, delay: idx * 0.1 }}
          className="grid grid-cols-[auto_1fr_auto] items-center gap-3 rounded-2xl border border-white/60 bg-white/90 px-4 py-3 text-left shadow-[0_6px_24px_rgba(48,38,80,0.12)] backdrop-blur-md"
        >
          <span className="inline-flex items-center gap-2 rounded-xl bg-[#f7f5ff] px-2.5 py-1.5 text-xs font-semibold text-[#100f12] border border-[#ebe5ff]">
            {card.icon}
            {card.actor}
          </span>
          <span className="text-sm text-[#100f12] leading-snug">{card.body}</span>
          <div>{card.badge}</div>
        </motion.div>
      ))}

      {/* Interactive human-in-the-loop Card 4 */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.32 }}
        className="grid grid-cols-1 sm:grid-cols-[auto_1fr_auto] items-center gap-3 rounded-2xl border border-white/60 bg-white/95 px-4 py-3 text-left shadow-[0_6px_24px_rgba(48,38,80,0.12)] backdrop-blur-md"
      >
        <span className="inline-flex items-center gap-2 rounded-xl bg-[#f7f5ff] px-2.5 py-1.5 text-xs font-semibold text-[#6d55bd] border border-[#d9cffa] justify-self-start">
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          @RecallOps
        </span>
        <span className="text-sm text-[#100f12] leading-snug">
          Status update drafted for customers, leadership, and Slack
        </span>
        <div>
          {statusSent ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
              <Check className="h-3.5 w-3.5" /> Sent by Marco R.
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setStatusSent(true)}
              className="rounded-full bg-[#6d55bd] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4a3e8a] transition-colors shadow-sm"
            >
              Send update
            </button>
          )}
        </div>
      </motion.div>

      {/* Interactive human-in-the-loop Card 5 */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: 0.42 }}
        className="grid grid-cols-1 sm:grid-cols-[auto_1fr_auto] items-center gap-3 rounded-2xl border border-white/60 bg-white/95 px-4 py-3 text-left shadow-[0_6px_24px_rgba(48,38,80,0.12)] backdrop-blur-md"
      >
        <span className="inline-flex items-center gap-2 rounded-xl bg-[#fafafa] px-2.5 py-1.5 text-xs font-semibold text-[#100f12] border border-[#d2d2d5] justify-self-start">
          <GitPullRequest className="h-4 w-4 text-[#6d55bd]" aria-hidden="true" />
          Coding Agent
        </span>
        <span className="text-sm text-[#100f12] leading-snug">
          Drafted PR #1288 to restore the limit to 2Gi. Checks passed
        </span>
        <div>
          {prMerged ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700 border border-emerald-200">
              <Check className="h-3.5 w-3.5" /> Merged by Dana K.
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setPrMerged(true)}
              className="rounded-full bg-[#100f12] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#302650] transition-colors shadow-sm"
            >
              Approve and merge
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
