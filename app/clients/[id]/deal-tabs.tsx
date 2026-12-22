"use client";

import { useState } from "react";
import clsx from "clsx";

/** Open and closed (won or lost) deals on one card, one at a time. */
export function DealTabs({ open, closed, openCount, closedCount }: { open: React.ReactNode; closed: React.ReactNode; openCount: number; closedCount: number }) {
  const [tab, setTab] = useState<"open" | "closed">(openCount === 0 && closedCount > 0 ? "closed" : "open");
  const tabs = [
    { key: "open", label: `Open (${openCount})` },
    { key: "closed", label: `Won & lost (${closedCount})` },
  ] as const;
  return (
    <div>
      <div role="tablist" aria-label="Deals" className="mb-3 flex gap-1 border-b border-slate-100">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`deals-tab-${t.key}`}
            aria-selected={tab === t.key}
            aria-controls={`deals-panel-${t.key}`}
            onClick={() => setTab(t.key)}
            className={clsx("-mb-px border-b-2 px-3 py-2 text-sm font-medium", tab === t.key ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`deals-panel-${tab}`} aria-labelledby={`deals-tab-${tab}`}>
        {tab === "open" ? open : closed}
      </div>
    </div>
  );
}
