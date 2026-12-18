import { CHART_CHROME, CHART_SERIES } from "@/lib/chart-colors";

export type BarRow = {
  key: string;
  label: string;
  /** Sets the bar's length. */
  value: number;
  /** The figure printed at the end of the row. */
  figure: string;
  /** Smaller text under the label. */
  detail?: string;
  /** Full description on hover. */
  title?: string;
  /** Drawn in the chrome gray: "Other", "Not set". */
  muted?: boolean;
};

/**
 * Ranked horizontal bars in one hue, figures printed beside them so no value
 * hides in a tooltip (dataviz: meter list / ranked bars). Plain HTML: no
 * chart library for a list.
 */
export function BarList({ rows, empty }: { rows: BarRow[]; empty: string }) {
  const max = Math.max(0, ...rows.map((r) => r.value));
  if (rows.length === 0 || max === 0) return <p className="py-6 text-center text-sm text-slate-400">{empty}</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.key} title={r.title ?? `${r.label}: ${r.figure}`}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className={r.muted ? "truncate text-slate-500" : "truncate text-slate-800"}>{r.label}</span>
            <span className="shrink-0 tabular-nums text-slate-700">{r.figure}</span>
          </div>
          <div className="mt-1 h-2 w-full">
            {r.value > 0 && (
              <div
                className="h-2 rounded-full"
                style={{ width: `${Math.max(1.5, (r.value / max) * 100)}%`, background: r.muted ? CHART_CHROME.baseline : CHART_SERIES.blue }}
              />
            )}
          </div>
          {r.detail && <p className="mt-0.5 text-xs text-slate-500">{r.detail}</p>}
        </li>
      ))}
    </ul>
  );
}
