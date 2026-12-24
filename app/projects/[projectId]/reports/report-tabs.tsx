"use client";

import { useEffect, useState } from "react";
import { PILL_BAR, pillCountClass, pillItemClass } from "@/components/ui/dashboard";

export type ReportTab = { key: string; label: string; count: number };

/**
 * One kind of report at a time, instead of five long cards stacked on one
 * page. Every panel stays mounted (only hidden), so a half-written note
 * survives a look at another tab; the open tab is kept in the address
 * (#sprint) so a refresh or a shared link lands on it.
 */
export function ReportTabs({ tabs, panels }: { tabs: ReportTab[]; panels: Record<string, React.ReactNode> }) {
  const [active, setActive] = useState(tabs[0]?.key ?? "");

  useEffect(() => {
    const fromHash = () => {
      const key = window.location.hash.slice(1);
      if (tabs.some((t) => t.key === key)) setActive(key);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [tabs]);

  const choose = (key: string) => {
    setActive(key);
    window.history.replaceState(null, "", `#${key}`);
  };

  return (
    <div className="space-y-4">
      <div>
        <div className={PILL_BAR} role="tablist" aria-label="Report type">
          {tabs.map((t) => {
            const on = t.key === active;
            return (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={`report-tab-${t.key}`}
                aria-selected={on}
                aria-controls={`report-panel-${t.key}`}
                onClick={() => choose(t.key)}
                className={pillItemClass(on)}
              >
                {t.label}
                {t.count > 0 && (
                  <span className={pillCountClass(on)}>{t.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      {tabs.map((t) => (
        <div key={t.key} id={`report-panel-${t.key}`} role="tabpanel" aria-labelledby={`report-tab-${t.key}`} hidden={t.key !== active}>
          {panels[t.key]}
        </div>
      ))}
    </div>
  );
}
