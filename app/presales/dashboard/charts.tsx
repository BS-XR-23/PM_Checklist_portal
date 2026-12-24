"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CHART_CHROME, CHART_CONTEXT_GRAY, CHART_SERIES } from "@/lib/chart-colors";
import { formatMoney, formatPct } from "@/lib/format";
import type { ForecastBucket, WinRateBucket } from "@/lib/presales-dashboard";

const axisTick = { fill: CHART_CHROME.muted, fontSize: 12 };
const tooltipStyle = { borderRadius: 8, borderColor: CHART_CHROME.gridline, fontSize: 13 };
// 2px surface gap between stacked segments (dataviz marks spec).
const gap = { stroke: "#ffffff", strokeWidth: 2 };
const compactMoney = (v: number) => (Math.abs(v) >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : Math.abs(v) >= 1000 ? `$${Math.round(v / 1000)}K` : `$${Math.round(v)}`);

// Legend keeps the stacking order (recharts sorts by name otherwise), in text ink rather than the series colour.
const legendText = (label: string) => <span style={{ color: CHART_CHROME.textSecondary }}>{label}</span>;

function TableView({ children }: { children: React.ReactNode }) {
  return (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-xs font-medium text-slate-500 hover:text-slate-800">Show as table</summary>
      <div className="mt-2 overflow-x-auto">{children}</div>
    </details>
  );
}

const th = "px-2 py-1 text-left text-xs font-medium text-slate-500";
const td = "px-2 py-1 tabular-nums text-slate-700";

/** Won and lost deals per month or quarter, stacked; the win rate is in the tooltip and the table. */
export function WinRateChart({ data }: { data: WinRateBucket[] }) {
  if (!data.some((b) => b.won + b.lost > 0)) return <p className="py-10 text-center text-sm text-slate-400">No deals won or lost in this period.</p>;
  return (
    <>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
          <CartesianGrid stroke={CHART_CHROME.gridline} vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: CHART_CHROME.baseline }} tickLine={false} interval="preserveStartEnd" />
          <YAxis allowDecimals={false} tick={axisTick} axisLine={false} tickLine={false} width={40} />
          <Tooltip
            cursor={{ fill: "rgba(0,0,0,0.04)" }}
            contentStyle={tooltipStyle}
            itemSorter={(item) => (item.dataKey === "lost" ? 0 : 1)}
            formatter={(value, name) => [value as number, name === "won" ? "Won" : "Lost"]}
            labelFormatter={(label, payload) => {
              const b = payload?.[0]?.payload as WinRateBucket | undefined;
              return `${label}${b && b.winRate !== null ? ` · win rate ${formatPct(b.winRate)}` : ""}`;
            }}
          />
          <Legend itemSorter={null} formatter={(v) => legendText(v === "won" ? "Won" : "Lost")} wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="won" stackId="a" fill={CHART_SERIES.blue} {...gap} maxBarSize={28} />
          <Bar dataKey="lost" stackId="a" fill={CHART_SERIES.orange} {...gap} radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
      <TableView>
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className={th}>Period</th>
              <th className={th}>Won</th>
              <th className={th}>Lost</th>
              <th className={th}>Win rate</th>
            </tr>
          </thead>
          <tbody>
            {data.map((b) => (
              <tr key={b.key} className="border-t border-slate-100">
                <td className={td}>{b.label}</td>
                <td className={td}>{b.won}</td>
                <td className={td}>{b.lost}</td>
                <td className={td}>{b.winRate === null ? "—" : formatPct(b.winRate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableView>
    </>
  );
}

// Labels as the deal page shows them (lib/colors.ts FORECAST_CATEGORY_COLORS).
const FORECAST_SERIES = [
  { key: "COMMIT", label: "Likely to win", color: CHART_SERIES.blue },
  { key: "BEST_CASE", label: "Possible", color: CHART_SERIES.orange },
  { key: "PIPELINE", label: "Long shot", color: CHART_SERIES.aqua },
  { key: "NONE", label: "Forecast not set", color: CHART_CONTEXT_GRAY },
] as const;

/** Open deals' value by expected close month, stacked by the owner's forecast. */
export function ForecastChart({ data }: { data: ForecastBucket[] }) {
  if (!data.some((b) => b.count > 0)) return <p className="py-10 text-center text-sm text-slate-400">No open deals.</p>;
  const shown = FORECAST_SERIES.filter((s) => data.some((b) => b[s.key] > 0));
  // A zero segment is charted as null so the tooltip lists only the forecasts a month has; the table keeps the zeros.
  const chartData = data.map((b) => ({ ...b, ...Object.fromEntries(FORECAST_SERIES.map((s) => [s.key, b[s.key] || null])) }));
  return (
    <>
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke={CHART_CHROME.gridline} vertical={false} />
          <XAxis dataKey="label" tick={axisTick} axisLine={{ stroke: CHART_CHROME.baseline }} tickLine={false} />
          <YAxis tickFormatter={compactMoney} tick={axisTick} axisLine={false} tickLine={false} width={56} />
          <Tooltip
            cursor={{ fill: "rgba(0,0,0,0.04)" }}
            contentStyle={tooltipStyle}
            itemSorter={(item) => -FORECAST_SERIES.findIndex((s) => s.key === item.dataKey)}
            formatter={(value, name) => [formatMoney(value as number), FORECAST_SERIES.find((s) => s.key === name)?.label ?? String(name)]}
            labelFormatter={(label, payload) => {
              const b = payload?.[0]?.payload as ForecastBucket | undefined;
              return b ? `${label} · ${b.count} deal${b.count === 1 ? "" : "s"} · weighted ${formatMoney(b.weightedUsd)}` : String(label);
            }}
          />
          <Legend itemSorter={null} formatter={(v) => legendText(FORECAST_SERIES.find((s) => s.key === v)?.label ?? String(v))} wrapperStyle={{ fontSize: 12 }} />
          {shown.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} stackId="f" fill={s.color} {...gap} maxBarSize={36} radius={i === shown.length - 1 ? [4, 4, 0, 0] : undefined} />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <TableView>
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className={th}>Close month</th>
              <th className={th}>Deals</th>
              {FORECAST_SERIES.map((s) => (
                <th key={s.key} className={th}>
                  {s.label}
                </th>
              ))}
              <th className={th}>Weighted</th>
            </tr>
          </thead>
          <tbody>
            {data.map((b) => (
              <tr key={b.key} className="border-t border-slate-100">
                <td className={td}>{b.label}</td>
                <td className={td}>{b.count}</td>
                {FORECAST_SERIES.map((s) => (
                  <td key={s.key} className={td}>
                    {b[s.key] ? formatMoney(b[s.key]) : "—"}
                  </td>
                ))}
                <td className={td}>{formatMoney(b.weightedUsd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableView>
    </>
  );
}
