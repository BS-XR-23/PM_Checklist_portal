"use client";

import { useState } from "react";
import { AiEmailDraft } from "@/components/ai/ai-email-draft";
import { delayNoticeEmail, type EmailContext } from "@/lib/client-email-ai";

const field = "w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";

/**
 * "Draft delay notice (AI)" on a milestone whose forecast is later than its
 * plan (experimental, plan section 8, item 8). The PM says why it moved and,
 * if they like, what we're doing about it; code states the milestone, both
 * dates and the slip, and the in-browser model writes the paragraph in
 * between from the PM's words only (lib/client-email-ai.ts).
 */
export function DelayNoticeDraft({ milestone, planned, forecast, ctx }: { milestone: string; planned: Date; forecast: Date; ctx: EmailContext }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [action, setAction] = useState("");

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-1.5 text-xs font-medium text-amber-700 hover:text-amber-800">
        Draft delay notice (AI, experimental)
      </button>
    );

  return (
    // The same amber panel as the other AI tools (CR impact, checklist Explain).
    <div className="mt-2 space-y-3 rounded-lg border border-amber-200 bg-amber-50/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-slate-600">
          An email telling the client this milestone moved. The dates come from the milestone; the AI writes only from what you put here, and nothing is sent.
        </p>
        <button type="button" onClick={() => setOpen(false)} className="shrink-0 text-xs text-slate-500 hover:text-slate-700">
          Close
        </button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">Why it moved</span>
          <textarea
            className={`${field} min-h-[72px] bg-white`}
            value={reason}
            maxLength={400}
            placeholder="The payment vendor sent the sandbox credentials 10 days late"
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-600">What we&apos;re doing about it (optional)</span>
          <textarea
            className={`${field} min-h-[72px] bg-white`}
            value={action}
            maxLength={400}
            placeholder="Two developers moved onto payments; QA testing the other modules in parallel"
            onChange={(e) => setAction(e.target.value)}
          />
        </label>
      </div>
      {!reason.trim() && <p className="text-xs text-slate-500">Say why it moved, then draft the email.</p>}
      <AiEmailDraft
        label="Draft the email"
        disabled={!reason.trim()}
        prepare={async () => (reason.trim() ? delayNoticeEmail({ milestone, planned, forecast, reason, action }, ctx) : { skip: "Say why it moved first." })}
      />
    </div>
  );
}
