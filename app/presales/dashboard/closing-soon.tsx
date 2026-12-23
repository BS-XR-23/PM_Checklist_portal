import Link from "next/link";
import type { PresalesStage } from "@prisma/client";
import { formatMoney, formatPct, formatShortDate } from "@/lib/format";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { EXPECTED_WINS_DAYS, STAGE_WIN_PROBABILITY, type ClosingWindow, type PipelineDeal } from "@/lib/presales-pipeline";

type ClosingDeal = PipelineDeal & {
  id: string;
  name: string;
  client: string | null;
  stage: PresalesStage;
  dealOwnerPerson: { name: string } | null;
};

const LIST_ROWS = 8;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Open deals expected to close in the next 90 days, and what they're likely worth (roadmap P2.2). */
export function ClosingSoon({ closing, today, showValues = true }: { closing: ClosingWindow<ClosingDeal>; today: Date; showValues?: boolean }) {
  const windowEnd = new Date(today.getTime() + EXPECTED_WINS_DAYS * 86_400_000);
  return (
    <>
      <h2 className="text-sm font-semibold text-slate-900">Expected to close in the next {EXPECTED_WINS_DAYS} days</h2>
      <p className="mb-3 mt-0.5 text-xs text-slate-500">
        By {formatShortDate(windowEnd)}, soonest first.{" "}
        {closing.count > 0 && !showValues && <>{plural(closing.count, "deal")}.</>}
        {closing.count > 0 && showValues && (
          <>
            {plural(closing.count, "deal")} worth {formatMoney(closing.valueUsd)}; <strong className="font-semibold text-slate-700">expected wins {formatMoney(closing.weightedUsd)}</strong> (value × stage win %).
          </>
        )}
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
                {showValues && (
                  <span className="shrink-0 text-right text-xs">
                    <span className="block font-semibold text-slate-800">{formatMoney(d.valueUsd)}</span>
                    <span className="block text-slate-400">weighted {formatMoney(d.weightedUsd)}</span>
                  </span>
                )}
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
      <NotInWindow closing={closing} showValues={showValues} />
    </>
  );
}

/** Counts the open deals the 90-day figure leaves out, so a low figure isn't a surprise. */
export function NotInWindow({ closing, showValues = true }: { closing: ClosingWindow<PipelineDeal>; showValues?: boolean }) {
  if (closing.pastDueCount === 0 && closing.noDateCount === 0) return null;
  return (
    <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-xs text-amber-900">
      Not in the {EXPECTED_WINS_DAYS}-day figure:{" "}
      {[
        closing.pastDueCount > 0 && `${plural(closing.pastDueCount, "deal")} past the expected close date${showValues ? ` (${formatMoney(closing.pastDueValueUsd)})` : ""}`,
        closing.noDateCount > 0 && `${plural(closing.noDateCount, "deal")} with no close date`,
      ]
        .filter(Boolean)
        .join(" and ")}
      .{" "}
      <Link href="/presales" prefetch={false} className="font-medium underline">
        Update them on the pipeline
      </Link>
    </p>
  );
}
