import clsx from "clsx";
import type { HealthTrend } from "@/lib/health-trend-core";

const STYLE = {
  worse: { arrow: "↓", className: "text-risk-600" },
  better: { arrow: "↑", className: "text-emerald-700" },
  same: { arrow: "→", className: "text-slate-500" },
} as const;

/**
 * Health against last week's snapshot: an arrow, with the full comparison on
 * hover and for screen readers. `label` adds "Worse than last week" (short) or the
 * whole comparison (full) beside it.
 * Renders nothing without a trend (no snapshot last week, or no data).
 * `relative` keeps the screen-reader text inside a scrolling table, so it
 * can't widen the page on a phone.
 */
export function HealthTrendArrow({ trend, label = "none", className }: { trend: HealthTrend | null | undefined; label?: "none" | "short" | "full"; className?: string }) {
  if (!trend) return null;
  const s = STYLE[trend.direction];
  return (
    <span className={clsx("relative text-xs font-semibold", label === "full" ? "block" : "inline-flex items-center gap-1", s.className, className)} title={trend.text}>
      <span aria-hidden="true">{s.arrow}</span>
      {label === "none" ? <span className="sr-only">{trend.text}</span> : <span className="font-medium"> {label === "full" ? trend.text : trend.text.split(":")[0]}</span>}
    </span>
  );
}
