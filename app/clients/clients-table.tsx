"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { formatMoney, formatPct, initials } from "@/lib/format";
import {
  CLIENT_FILTERS,
  CLIENT_KIND_LABELS,
  agoLabel,
  clientListQuery,
  defaultDir,
  filterClients,
  sortClients,
  type ClientFilter,
  type ClientKind,
  type ClientListRow,
  type ClientSort,
  type SortDir,
} from "@/lib/client-list-core";
import { dashboardTotals, kindOf, moneySegments, type DashboardTotals, type InvoiceStanding, type MonthBucket } from "@/lib/client-dashboard-core";

// Colors follow the portal's rules (tailwind.config.ts): brand = action and
// selection, good = collected / active, warn = waiting (due, prospect,
// pipeline), risk = overdue, slate = neutral (to bill, past, no work).

const CARD = "rounded-2xl border border-white bg-white/85 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur";
const STRIPES = "bg-[repeating-linear-gradient(45deg,#E2E8F0_0_6px,#CBD5E1_6px_8px)]";

const KIND_STYLE: Record<ClientKind, { pill: string; dot: string; bar: string }> = {
  active: { pill: "bg-good-50 text-good-700", dot: "bg-good-500", bar: "bg-good-500" },
  prospect: { pill: "bg-warn-50 text-warn-700", dot: "bg-warn-500", bar: "bg-warn-500" },
  past: { pill: "bg-slate-100 text-slate-600", dot: "bg-slate-400", bar: "bg-slate-400" },
  none: { pill: "bg-slate-100 text-slate-600", dot: "bg-slate-300", bar: "bg-slate-300" },
};
const KIND_ORDER: ClientKind[] = ["active", "prospect", "past", "none"];
const KIND_SHORT: Record<ClientKind, string> = { active: "active", prospect: "prospect", past: "past", none: "no work yet" };

const COLUMNS: { key: ClientSort | null; label: string; right?: boolean; className?: string }[] = [
  { key: "name", label: "Client", className: "min-w-[250px]" },
  { key: null, label: "Status" },
  { key: "contract", label: "Signed value" },
  { key: "collected", label: "Collected", right: true },
  { key: "outstanding", label: "Invoiced, unpaid", right: true },
  { key: "tobill", label: "To bill", right: true },
  { key: "pipeline", label: "Pipeline", right: true },
  { key: "updated", label: "Last activity", right: true, className: "hidden 2xl:table-cell" },
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const days = (n: number) => plural(n, "day");
/** $2.6k style, for chart labels. */
const compact = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(v >= 100_000 ? 0 : 1)}k` : formatMoney(v));

function KindPill({ kind }: { kind: ClientKind }) {
  const s = KIND_STYLE[kind];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", s.pill)}>
      <span className={clsx("h-1.5 w-1.5 rounded-full", s.dot)} aria-hidden />
      {CLIENT_KIND_LABELS[kind]}
    </span>
  );
}

/** A signed contract as one bar: collected, invoiced due, invoiced overdue, still to bill. */
function MoneyBar({ money, invoices, className }: { money: ClientListRow["money"]; invoices: InvoiceStanding; className?: string }) {
  const s = moneySegments(money, invoices);
  return (
    <div className={clsx("flex gap-0.5 overflow-hidden rounded-full", className)} aria-hidden>
      {s.collected > 0 && <div className="bg-good-500" style={{ width: `${s.collected * 100}%` }} />}
      {s.due > 0 && <div className="min-w-[3px] bg-warn-500" style={{ width: `${s.due * 100}%` }} />}
      {s.overdue > 0 && <div className="min-w-[3px] bg-risk-500" style={{ width: `${s.overdue * 100}%` }} />}
      <div className={clsx("flex-1", STRIPES)} />
    </div>
  );
}

/** The second line under an unpaid amount: how overdue, or when it falls due. */
function invoiceNote(inv: InvoiceStanding): { text: string; risk: boolean } | null {
  if (inv.overdueCount > 0) return { text: `Overdue ${days(inv.oldestOverdueDays)}${inv.dueCount ? ` · ${formatMoney(inv.due)} due` : ""}`, risk: true };
  if (inv.dueCount === 0) return null;
  if (inv.nextDueDays === null) return { text: "No due date", risk: false };
  return { text: inv.nextDueDays === 0 ? "Due today" : `Due in ${days(inv.nextDueDays)}`, risk: false };
}

const Dash = () => <span className="text-slate-400">—</span>;

function Icon({ d, className }: { d: string; className?: string }) {
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={d} />
    </svg>
  );
}

function Kpi({ icon, tone, label, children }: { icon: string; tone: string; label: string; children: React.ReactNode }) {
  return (
    <div className={clsx(CARD, "flex min-w-0 flex-col gap-2.5 p-4")}>
      <div className="flex items-center gap-2.5">
        <span className={clsx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", tone)}>
          <Icon d={icon} />
        </span>
        <span className="text-sm font-semibold text-slate-600">{label}</span>
      </div>
      {children}
    </div>
  );
}

function KpiCards({ t, of, ownMoneyOnly }: { t: DashboardTotals; of: number | null; ownMoneyOnly: boolean }) {
  const signedClients = t.kinds.active + t.kinds.past; // clients with projects
  return (
    <section aria-label="Totals for the clients shown" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
      <Kpi icon="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3" tone="bg-brand-50 text-brand-600" label="Clients">
        <p className="text-3xl font-extrabold tabular-nums text-slate-900">
          {t.clients}
          {of !== null && <span className="ml-1.5 text-sm font-medium text-slate-500">of {of}</span>}
        </p>
        {t.clients > 0 && (
          <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {KIND_ORDER.filter((k) => t.kinds[k] > 0).map((k) => (
              <div key={k} className={KIND_STYLE[k].bar} style={{ width: `${(t.kinds[k] / t.clients) * 100}%` }} />
            ))}
          </div>
        )}
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
          {KIND_ORDER.filter((k) => t.kinds[k] > 0).map((k) => (
            <span key={k}>
              <b className={k === "active" ? "text-good-700" : k === "prospect" ? "text-warn-700" : "text-slate-700"}>{t.kinds[k]}</b> {KIND_SHORT[k]}
            </span>
          ))}
        </p>
      </Kpi>
      <Kpi icon="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M9 15l2 2 4-4" tone="bg-brand-50 text-brand-600" label="Signed contracts">
        <p className="truncate text-3xl font-extrabold tabular-nums text-slate-900">{formatMoney(t.contract)}</p>
        <p className="text-xs text-slate-600">
          {ownMoneyOnly ? "Your projects only" : plural(signedClients, "client")} · prospects not included
        </p>
      </Kpi>
      <Kpi icon="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6" tone="bg-good-50 text-good-600" label="Collected">
        <p className="truncate text-3xl font-extrabold tabular-nums text-good-700">{formatMoney(t.collected)}</p>
        <div className="h-2 overflow-hidden rounded-full bg-slate-200" aria-hidden>
          <div className="h-full rounded-full bg-good-500" style={{ width: `${t.contract ? Math.min(100, (t.collected / t.contract) * 100) : 0}%` }} />
        </div>
        <p className="text-xs text-slate-600">{t.contract ? `${formatPct(t.collected / t.contract)} of signed value` : "Nothing signed yet"}</p>
      </Kpi>
      <Kpi icon="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2" tone="bg-warn-50 text-warn-600" label="Invoiced, unpaid">
        <p className="truncate text-3xl font-extrabold tabular-nums text-warn-700">{formatMoney(t.awaiting)}</p>
        <div className="flex flex-wrap gap-1.5">
          {t.invoices.overdueCount > 0 && (
            <span className="rounded-full bg-risk-50 px-2 py-0.5 text-xs font-semibold text-risk-700">
              {t.invoices.overdueCount} overdue · {formatMoney(t.invoices.overdue)}
            </span>
          )}
          {t.invoices.dueCount > 0 && (
            <span className="rounded-full bg-warn-50 px-2 py-0.5 text-xs font-semibold text-warn-800">
              {t.invoices.dueCount} due · {formatMoney(t.invoices.due)}
            </span>
          )}
          {t.awaiting === 0 && <span className="text-xs text-slate-600">No unpaid invoices</span>}
        </div>
      </Kpi>
      <Kpi icon="M5 6h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zM3 10h18M16 14h2" tone="bg-slate-100 text-slate-600" label="Remaining to bill">
        <p className="truncate text-3xl font-extrabold tabular-nums text-slate-700">{formatMoney(t.notInvoiced)}</p>
        <p className="text-xs text-slate-600">Signed, not invoiced yet</p>
      </Kpi>
    </section>
  );
}

const LEGEND = [
  { label: "Collected", className: "bg-good-500" },
  { label: "Invoiced, due", className: "bg-warn-500" },
  { label: "Invoiced, overdue", className: "bg-risk-500" },
  { label: "Remaining to bill", className: STRIPES },
];
const MAX_BARS = 6;

function WhereTheMoneyIs({ rows, t, dealValues }: { rows: ClientListRow[]; t: DashboardTotals; dealValues: boolean }) {
  const signed = rows.filter((r) => r.money.contractValue > 0).sort((a, b) => b.money.contractValue - a.money.contractValue);
  return (
    <section className={clsx(CARD, "flex min-w-0 flex-[3_1_520px] flex-col gap-4 p-5")} aria-labelledby="money-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="money-heading" className="text-lg font-bold text-slate-900">
          Where the money is
        </h2>
        <span className="text-sm text-slate-600">Each bar is one client&apos;s signed work</span>
      </div>
      {signed.length === 0 ? (
        <p className="text-sm text-slate-600">No signed work for the clients shown.</p>
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex justify-between text-sm font-semibold text-slate-900">
              <span>All signed work</span>
              <span className="tabular-nums">{formatMoney(t.contract)}</span>
            </div>
            <MoneyBar money={{ contractValue: t.contract, collected: t.collected, awaiting: t.awaiting, scheduled: 0, unallocated: 0, notInvoiced: t.notInvoiced }} invoices={t.invoices} className="h-4" />
          </div>
          {signed.slice(0, MAX_BARS).map((r) => (
            <div key={r.id} className="space-y-1.5">
              <div className="flex justify-between gap-3 text-sm">
                <Link href={`/clients/${r.id}`} className="min-w-0 truncate text-slate-800 hover:text-brand-700 hover:underline">
                  {r.name}
                </Link>
                <span className="tabular-nums text-slate-700">{formatMoney(r.money.contractValue)}</span>
              </div>
              <MoneyBar money={r.money} invoices={r.invoices} className="h-2.5" />
            </div>
          ))}
          {signed.length > MAX_BARS && <p className="text-xs text-slate-600">And {plural(signed.length - MAX_BARS, "more client")} in the table below.</p>}
          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700">
            {LEGEND.map((l) => (
              <li key={l.label} className="flex items-center gap-1.5">
                <span className={clsx("h-3 w-3 rounded", l.className)} aria-hidden />
                {l.label}
              </li>
            ))}
          </ul>
        </>
      )}
      {t.openDeals > 0 && (
        <div className="mt-auto flex flex-wrap items-center gap-3 rounded-xl border-[1.5px] border-dashed border-warn-400 bg-warn-50/80 px-4 py-3">
          <Icon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" className="shrink-0 text-warn-700" />
          <p className="min-w-0 flex-1 basis-56 text-sm text-warn-900">
            <b>
              Presales pipeline: {dealValues ? `${formatMoney(t.openValue)} in ` : ""}
              {plural(t.openDeals, "open deal")}
            </b>
            . Not signed, so not counted above.
          </p>
          <Link href="/presales" className="text-sm font-semibold text-warn-800 hover:underline">
            Open Presales →
          </Link>
        </div>
      )}
    </section>
  );
}

const CHART_PX = 150;

function CollectedPerMonth({ t, months }: { t: DashboardTotals; months: MonthBucket[] }) {
  const max = Math.max(...t.collectedByMonth, 0);
  const total = t.collectedByMonth.reduce((s, v) => s + v, 0);
  const best = max > 0 ? t.collectedByMonth.indexOf(max) : -1;
  return (
    <section className={clsx(CARD, "flex min-w-0 flex-[2_1_360px] flex-col gap-4 p-5")} aria-labelledby="monthly-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="monthly-heading" className="text-lg font-bold text-slate-900">
          Collected per month
        </h2>
        <span className="text-sm text-slate-600">Last {months.length} months, by paid date</span>
      </div>
      <ul className="flex h-[200px] items-end gap-3 border-b border-slate-300 bg-[repeating-linear-gradient(to_top,transparent_0_49px,#E2E8F0_49px_50px)] px-1">
        {months.map((m, i) => {
          const v = t.collectedByMonth[i] ?? 0;
          return (
            <li key={m.key} className="flex flex-1 flex-col items-center gap-1.5" title={`${m.title}: ${formatMoney(v)}`}>
              <span className={clsx("text-xs tabular-nums", i === best ? "font-bold text-good-700" : "text-slate-600")} aria-hidden>
                {compact(v)}
              </span>
              <span
                aria-hidden
                className={clsx("w-full max-w-10 rounded-t-lg", v > 0 ? "bg-gradient-to-b from-good-400 to-good-600" : "bg-slate-300")}
                style={{ height: v > 0 && max > 0 ? Math.max(4, (v / max) * CHART_PX) : 3 }}
              />
              <span className="sr-only">
                {m.title}: {formatMoney(v)}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="-mt-2 flex gap-3 px-1 text-xs text-slate-600" aria-hidden>
        {months.map((m) => (
          <span key={m.key} className="flex-1 text-center">
            {m.label}
          </span>
        ))}
      </div>
      <div className="mt-auto space-y-1 border-t border-slate-200 pt-3">
        <div className="flex justify-between text-sm">
          <span className="text-slate-600">Total, {months.length} months</span>
          <b className="tabular-nums text-good-700">{formatMoney(total)}</b>
        </div>
        {t.paidUndated > 0 && <p className="text-xs text-slate-600">{formatMoney(t.paidUndated)} was paid before paid dates were recorded, so it isn&apos;t shown by month.</p>}
      </div>
    </section>
  );
}

/** The Clients page below the header: totals, the two charts and the list, all from the rows shown. */
export function ClientsDashboard({
  rows,
  months,
  initial,
  ownMoneyOnly = false,
  dealValues = true,
}: {
  rows: ClientListRow[];
  months: MonthBucket[];
  initial: { q: string; show: ClientFilter; sort: { key: ClientSort; dir: SortDir } };
  ownMoneyOnly?: boolean;
  /** presales.money: without it open deals show as a count, their values taken out on the server. */
  dealValues?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState(initial.q);
  const [show, setShow] = useState<ClientFilter>(initial.show);
  const [sort, setSort] = useState(initial.sort);
  const [now] = useState(() => new Date());

  const { rows: filtered, counts } = useMemo(() => filterClients(rows, q, show), [rows, q, show]);
  const shown = useMemo(() => sortClients(filtered, sort.key, sort.dir), [filtered, sort]);
  const t = useMemo(() => dashboardTotals(shown, months.length), [shown, months.length]);

  // Keep the address in step, so a filtered list can be shared and Back returns to it.
  useEffect(() => {
    window.history.replaceState(null, "", `/clients${clientListQuery(q, show, sort)}`);
  }, [q, show, sort]);

  const sortBy = (key: ClientSort) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: defaultDir(key) }));
  const filtersOn = q.trim() !== "" || show !== "all";
  const reset = () => {
    setQ("");
    setShow("all");
  };

  return (
    <div className="space-y-5">
      <KpiCards t={t} of={filtersOn ? rows.length : null} ownMoneyOnly={ownMoneyOnly} />
      {ownMoneyOnly && (
        <p className="rounded-xl border border-brand-100 bg-brand-50/90 px-3 py-2 text-xs text-brand-900">
          Signed value, collected, unpaid and to bill are for the projects you manage. Project counts and open deals include everything.
        </p>
      )}

      <div className="flex flex-wrap gap-4">
        <WhereTheMoneyIs rows={shown} t={t} dealValues={dealValues} />
        <CollectedPerMonth t={t} months={months} />
      </div>

      <section className={clsx(CARD, "space-y-4 p-5")} aria-labelledby="list-heading">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 basis-52">
            <h2 id="list-heading" className="text-lg font-bold text-slate-900">
              All clients
            </h2>
            <p className="text-xs text-slate-600">Click a client to open it.</p>
          </div>
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {CLIENT_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={show === f.key}
                onClick={() => setShow(f.key)}
                className={clsx(
                  "min-h-9 rounded-full border px-3 text-xs font-semibold",
                  show === f.key ? "border-brand-600 bg-brand-600 text-white shadow-[0_4px_12px_rgba(37,99,235,0.3)]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                )}
              >
                {f.label} <span className={show === f.key ? "text-brand-100" : "text-slate-500"}>· {counts[f.key]}</span>
              </button>
            ))}
          </div>
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or industry"
            aria-label="Search clients"
            className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm sm:w-60"
          />
        </div>

        {shown.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm text-slate-600">{rows.length === 0 ? "No clients yet. They're added when a project or deal names one." : "No client matches."}</p>
            {filtersOn && (
              <button type="button" onClick={reset} className="mt-2 text-xs font-semibold text-brand-700 hover:underline">
                Clear search and filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Phone: one card per client */}
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white md:hidden">
              {shown.map((r) => {
                const note = invoiceNote(r.invoices);
                return (
                  <li key={r.id}>
                    <Link href={`/clients/${r.id}`} className="block space-y-2 p-3 hover:bg-slate-50">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate font-semibold text-brand-700">{r.name}</span>
                        <KindPill kind={kindOf(r)} />
                      </div>
                      <p className="text-xs text-slate-600">{[r.industry, r.projects ? `${r.active} active of ${plural(r.projects, "project")}` : null].filter(Boolean).join(" · ") || "No projects"}</p>
                      {r.money.contractValue > 0 && (
                        <>
                          <MoneyBar money={r.money} invoices={r.invoices} className="h-2" />
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                            <span className="text-slate-700">{formatMoney(r.money.contractValue)} signed</span>
                            <span className="text-good-700">{formatMoney(r.money.collected)} collected</span>
                            {r.money.awaiting > 0 && (
                              <span className={clsx("font-semibold", note?.risk ? "text-risk-700" : "text-warn-800")}>
                                {formatMoney(r.money.awaiting)} unpaid{note ? ` · ${note.text}` : ""}
                              </span>
                            )}
                          </div>
                        </>
                      )}
                      {r.openDeals > 0 && <p className="text-xs text-warn-800">{dealValues ? `${formatMoney(r.openValue)} in ${plural(r.openDeals, "open deal")}` : plural(r.openDeals, "open deal")}</p>}
                    </Link>
                  </li>
                );
              })}
            </ul>

            {/* Wider screens: a sortable table */}
            <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block">
              <table className="w-full min-w-[960px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    {COLUMNS.map((c) => {
                      const active = c.key !== null && sort.key === c.key;
                      const label = c.key === "pipeline" && !dealValues ? "Open deals" : c.label;
                      return (
                        <th
                          key={c.label}
                          scope="col"
                          aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                          className={clsx("whitespace-nowrap px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-600", c.right ? "text-right" : "text-left", c.className)}
                        >
                          {c.key === null ? (
                            label
                          ) : (
                            <button type="button" onClick={() => sortBy(c.key as ClientSort)} className={clsx("inline-flex items-center gap-1 uppercase hover:text-slate-900", active && "text-slate-900")}>
                              {label}
                              <span aria-hidden className={active ? "" : "text-slate-400"}>
                                {active ? (sort.dir === "asc" ? "↑" : "↓") : "↕"}
                              </span>
                            </button>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => {
                    const kind = kindOf(r);
                    const note = invoiceNote(r.invoices);
                    const signed = r.money.contractValue > 0;
                    return (
                      <tr key={r.id} className="cursor-pointer align-top hover:bg-slate-50/80" onClick={(e) => !(e.target as HTMLElement).closest("a") && router.push(`/clients/${r.id}`)}>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <span aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-xs font-bold text-slate-700">
                              {initials(r.name)}
                            </span>
                            <div className="min-w-0">
                              <Link href={`/clients/${r.id}`} className="font-semibold text-brand-700 hover:underline">
                                {r.name}
                              </Link>
                              <p className="text-xs text-slate-600">
                                {[r.industry, r.projects ? `${plural(r.projects, "project")}${r.active && r.active < r.projects ? `, ${r.active} active` : ""}` : r.openDeals ? null : "No projects yet"]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <KindPill kind={kind} />
                        </td>
                        <td className="px-4 py-3.5">
                          {signed ? (
                            <div className="w-36">
                              <p className="font-semibold tabular-nums text-slate-900">{formatMoney(r.money.contractValue)}</p>
                              <MoneyBar money={r.money} invoices={r.invoices} className="mt-1.5 h-1.5" />
                            </div>
                          ) : (
                            <Dash />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          {signed ? (
                            <>
                              <p className={clsx("font-semibold tabular-nums", r.money.collected > 0 ? "text-good-700" : "text-slate-700")}>{formatMoney(r.money.collected)}</p>
                              <p className="text-xs text-slate-600">{formatPct(r.money.collected / r.money.contractValue)}</p>
                            </>
                          ) : (
                            <Dash />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          {r.money.awaiting > 0 ? (
                            <>
                              <p className={clsx("font-semibold tabular-nums", note?.risk ? "text-risk-700" : "text-warn-700")}>{formatMoney(r.money.awaiting)}</p>
                              {note && <p className={clsx("text-xs", note.risk ? "font-semibold text-risk-700" : "text-warn-700")}>{note.text}</p>}
                            </>
                          ) : (
                            <Dash />
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right tabular-nums text-slate-700">{r.money.notInvoiced > 0 ? formatMoney(r.money.notInvoiced) : <Dash />}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          {r.openDeals > 0 ? (
                            <span className="inline-block rounded-lg border-[1.5px] border-dashed border-warn-400 px-2 py-0.5 text-xs font-semibold tabular-nums text-warn-800">
                              {dealValues ? `${formatMoney(r.openValue)} · ${plural(r.openDeals, "deal")}` : plural(r.openDeals, "deal")}
                            </span>
                          ) : (
                            <Dash />
                          )}
                        </td>
                        <td className="hidden whitespace-nowrap px-4 py-3.5 text-right text-xs text-slate-600 2xl:table-cell">{agoLabel(r.lastUpdated, now) ?? <Dash />}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-bold">
                    <th scope="row" className="px-4 py-3 text-left text-slate-900">
                      Total, {plural(t.clients, "client")}
                    </th>
                    <td className="px-4 py-3" />
                    <td className="px-4 py-3 tabular-nums text-slate-900">{formatMoney(t.contract)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-good-700">{formatMoney(t.collected)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-warn-700">{formatMoney(t.awaiting)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">{formatMoney(t.notInvoiced)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-warn-800">{t.openDeals === 0 ? <Dash /> : dealValues ? formatMoney(t.openValue) : plural(t.openDeals, "deal")}</td>
                    <td className="hidden px-4 py-3 2xl:table-cell" />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </section>
      <p className="text-xs text-slate-600">
        Invoiced, unpaid = billed, not paid yet; overdue once past its payment due date. To bill = signed but not invoiced yet.{" "}
        {dealValues ? <>Pipeline = open presales deals, in USD at the portal&apos;s dollar rate. </> : null}Deleted projects and deals aren&apos;t counted; projects and deals with no client named
        aren&apos;t on this list.
      </p>
    </div>
  );
}
