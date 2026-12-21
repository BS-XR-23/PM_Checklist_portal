import Link from "next/link";
import type { PresalesStage } from "@prisma/client";
import { SectionHeader } from "@/components/ui/section-header";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { TrendBar } from "@/components/ui/trend-bar";
import { IconTarget } from "@/components/layout/icons";
import { formatMoney, formatPct, formatShortDate } from "@/lib/format";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { STAGE_ORDER } from "@/lib/presales-stage";
import { EXPECTED_WINS_DAYS, STAGE_WIN_PROBABILITY, type ClosingWindow, type PipelineDeal, type PipelineSummary } from "@/lib/presales-pipeline";

export type PortfolioDeal = PipelineDeal & {
  id: string;
  name: string;
  client: string | null;
  expectedCloseDate: Date | null;
  dealOwnerPerson: { name: string } | null;
};

const LIST_ROWS = 8;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Presales pipeline on the Portfolio (roadmap P2.2): open deals, their value
 * and weighted value, and what's expected to be won in the next 90 days. The
 * page renders it only for roles that may see presales (canViewPresales).
 */
export function PipelineSection({ summary, closing, today }: { summary: PipelineSummary; closing: ClosingWindow<PortfolioDeal>; today: Date }) {
  const windowEnd = new Date(today.getTime() + EXPECTED_WINS_DAYS * 86_400_000);
  const maxStage = Math.max(1, ...STAGE_ORDER.map((s) => summary.byStage[s].valueUsd));

  return (
    <div id="pipeline" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4">
      <SectionHeader
        icon={<IconTarget />}
        iconWrapClass="bg-blue-50 text-blue-600"
        title={
          <span className="inline-flex items-center gap-1.5">
            Presales Pipeline
            <InfoTooltip
              text={`Open deals on the presales pipeline, in USD at the portal's dollar rate. Weighted value = value × the stage's win probability (${STAGE_ORDER.map((s) => `${PRESALES_STAGE_COLORS[s].label} ${formatPct(STAGE_WIN_PROBABILITY[s])}`).join(", ")}). Expected wins = the weighted value of open deals expected to close in the next ${EXPECTED_WINS_DAYS} days.`}
            />
          </span>
        }
        action={
          <Link href="/presales" prefetch={false} className="text-xs font-medium text-indigo-600 hover:text-indigo-700 whitespace-nowrap">
            Open pipeline →
          </Link>
        }
      />

      {summary.openCount === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-400">No open deals on the presales pipeline.</p>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-5">
          <div className="lg:col-span-2 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <Figure label="Open deals" value={String(summary.openCount)} detail={formatMoney(summary.openValueUsd)} />
              <Figure label="Weighted value" value={formatMoney(summary.weightedValueUsd)} detail="value × stage win %" />
              <Figure
                label="Expected wins"
                value={closing.count ? formatMoney(closing.weightedUsd) : "—"}
                detail={`next ${EXPECTED_WINS_DAYS} days · ${closing.count ? `${plural(closing.count, "deal")} worth ${formatMoney(closing.valueUsd)}` : "nothing due to close"}`}
              />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1.5">Open value by stage</p>
              <div className="space-y-1.5">
                {STAGE_ORDER.map((s: PresalesStage) => (
                  <TrendBar key={s} label={`${PRESALES_STAGE_COLORS[s].label} (${summary.byStage[s].count})`} value={summary.byStage[s].valueUsd} max={maxStage} format={formatMoney} />
                ))}
              </div>
            </div>
            {(closing.pastDueCount > 0 || closing.noDateCount > 0) && (
              <p className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900">
                Not in the {EXPECTED_WINS_DAYS}-day figure:{" "}
                {[
                  closing.pastDueCount > 0 && `${plural(closing.pastDueCount, "deal")} past the expected close date (${formatMoney(closing.pastDueValueUsd)})`,
                  closing.noDateCount > 0 && `${plural(closing.noDateCount, "deal")} with no close date`,
                ]
                  .filter(Boolean)
                  .join(" and ")}
                .{" "}
                <Link href="/presales" prefetch={false} className="font-medium underline">
                  Update them on the pipeline
                </Link>
              </p>
            )}
          </div>

          <div className="lg:col-span-3">
            <p className="mb-2 text-xs font-medium text-slate-500">
              Expected to close by {formatShortDate(windowEnd)} — soonest first
            </p>
            {closing.deals.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-400">No open deal is expected to close in the next {EXPECTED_WINS_DAYS} days.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {closing.deals.slice(0, LIST_ROWS).map((d) => (
                  <li key={d.id}>
                    <Link href={`/presales/${d.id}`} prefetch={false} className="flex items-center gap-3 rounded-md px-1.5 py-1.5 hover:bg-slate-50">
                      <span className="w-14 shrink-0 text-xs font-semibold text-slate-500">{d.closeInDays === 0 ? "Today" : formatShortDate(d.expectedCloseDate)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-slate-800">{d.name}</span>
                        <span className="block truncate text-xs text-slate-400">
                          {[d.client, d.dealOwnerPerson?.name ?? "No owner", `${PRESALES_STAGE_COLORS[d.stage].label} ${formatPct(STAGE_WIN_PROBABILITY[d.stage])}`, d.onHold && "On hold"].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs">
                        <span className="block font-semibold text-slate-800">{formatMoney(d.valueUsd)}</span>
                        <span className="block text-slate-400">weighted {formatMoney(d.weightedUsd)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {closing.deals.length > LIST_ROWS && (
              <p className="mt-2 text-xs text-slate-500">
                And {closing.deals.length - LIST_ROWS} more.{" "}
                <Link href="/presales" prefetch={false} className="font-medium text-indigo-600 hover:text-indigo-700">
                  See all on the pipeline
                </Link>
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Figure({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="text-xl font-bold text-slate-900 truncate">{value}</p>
      <p className="text-[11px] text-slate-400">{detail}</p>
    </div>
  );
}
