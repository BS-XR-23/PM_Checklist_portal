import Link from "next/link";
import { SectionHeader } from "@/components/ui/section-header";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { IconTarget } from "@/components/layout/icons";
import { formatMoney, formatPct } from "@/lib/format";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { STAGE_ORDER } from "@/lib/presales-stage";
import { NotInWindow } from "@/app/presales/dashboard/closing-soon";
import { EXPECTED_WINS_DAYS, STAGE_WIN_PROBABILITY, type ClosingWindow, type PipelineDeal, type PipelineSummary } from "@/lib/presales-pipeline";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Presales in short on the Portfolio's Overview (roadmap P2.2): open deals,
 * their value and weighted value, and what's expected to be won in the next 90
 * days. The Presales dashboard has the rest. The page renders it only for roles that
 * may see presales (canViewPresales). Without `showValues` (presales.money) it
 * shows counts only.
 */
export function PipelineSection({ summary, closing, showValues }: { summary: PipelineSummary; closing: ClosingWindow<PipelineDeal>; showValues: boolean }) {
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
          <Link href="/presales/dashboard" prefetch={false} className="text-xs font-medium text-indigo-600 hover:text-indigo-700 whitespace-nowrap">
            Presales dashboard →
          </Link>
        }
      />

      {summary.openCount === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-400">No open deals on the presales pipeline.</p>
      ) : !showValues ? (
        <div>
          <div className="grid grid-cols-3 gap-3">
            <Figure label="Open deals" value={String(summary.openCount)} detail="deal values hidden" />
            <Figure label="Closing soon" value={String(closing.count)} detail={`next ${EXPECTED_WINS_DAYS} days`} />
            <Figure label="Past their close date" value={String(closing.pastDueCount)} detail={closing.noDateCount ? `${plural(closing.noDateCount, "deal")} with no date` : "every deal has a date"} />
          </div>
          <p className="mt-3 text-[11px] text-slate-400">Deal values need Sees money or Presales &amp; clients.</p>
        </div>
      ) : (
        <div>
          <div className="grid grid-cols-3 gap-3">
            <Figure label="Open deals" value={String(summary.openCount)} detail={formatMoney(summary.openValueUsd)} />
            <Figure label="Weighted value" value={formatMoney(summary.weightedValueUsd)} detail="value × stage win %" />
            <Figure
              label="Expected wins"
              value={closing.count ? formatMoney(closing.weightedUsd) : "—"}
              detail={`next ${EXPECTED_WINS_DAYS} days · ${closing.count ? `${plural(closing.count, "deal")} worth ${formatMoney(closing.valueUsd)}` : "nothing due to close"}`}
            />
          </div>
          <NotInWindow closing={closing} />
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
