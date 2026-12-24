import { formatDate } from "@/lib/format";
import { describeChange, type StateChangeRow } from "@/lib/presales-history";

export type PresalesHistoryRow = StateChangeRow & { id: string; at: Date; changedByName: string | null; backfilled: boolean };

/** How the deal moved: stage, Won / Lost / Reopened and hold changes, newest first. */
export function PresalesHistory({ rows }: { rows: PresalesHistoryRow[] }) {
  const anyBackfilled = rows.some((r) => r.backfilled);
  return (
    <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)]">
      <header className="border-b border-slate-100 px-5 py-3.5">
        <h2 className="text-base font-semibold text-slate-900">Stage history</h2>
        <p className="text-xs text-slate-500">Every stage move, Won, Lost, Reopened and hold change.</p>
      </header>
      {rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-400">No history recorded for this deal.</p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {rows.map((r) => (
            <li key={r.id} className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-sm">
              <span className="min-w-0 text-slate-800">{describeChange(r)}</span>
              <span className="shrink-0 text-xs text-slate-400">
                {formatDate(r.at)}
                {r.changedByName ? ` · ${r.changedByName}` : ""}
                {r.backfilled ? " *" : ""}
              </span>
            </li>
          ))}
        </ol>
      )}
      {anyBackfilled && (
        <p className="border-t border-slate-100 px-5 py-2.5 text-[11px] text-slate-400">* Rebuilt from the activity log; earlier changes may be missing.</p>
      )}
    </section>
  );
}
