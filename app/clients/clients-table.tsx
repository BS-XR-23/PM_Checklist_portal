"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { formatMoney, formatPct } from "@/lib/format";
import {
  CLIENT_FILTERS,
  CLIENT_KIND_LABELS,
  agoLabel,
  clientKind,
  clientListQuery,
  clientTotals,
  defaultDir,
  filterClients,
  sortClients,
  type ClientFilter,
  type ClientListRow,
  type ClientSort,
  type SortDir,
} from "@/lib/client-list-core";

const COLUMNS: { key: ClientSort; label: string; right?: boolean; className?: string }[] = [
  { key: "name", label: "Client" },
  { key: "projects", label: "Projects", right: true },
  { key: "contract", label: "Contract value", right: true },
  { key: "outstanding", label: "Outstanding", right: true },
  { key: "pipeline", label: "Open pipeline", right: true },
  { key: "updated", label: "Last updated", right: true, className: "hidden xl:table-cell" },
];

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function KindBadge({ r }: { r: ClientListRow }) {
  const kind = clientKind({ projects: r.projects, active: r.active, deals: r.openDeals });
  if (kind === "active") return null; // the usual case: no badge
  return (
    <span className={clsx("rounded-full px-1.5 py-0.5 text-[10px] font-medium", kind === "prospect" ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-500")}>{CLIENT_KIND_LABELS[kind]}</span>
  );
}

/** Contract value with a thin bar of how much of it is collected. */
function Contract({ r }: { r: ClientListRow }) {
  const { contractValue, collected } = r.money;
  if (!contractValue) return <span className="text-slate-300">—</span>;
  const pct = Math.min(1, collected / contractValue);
  return (
    <div className="ml-auto w-32">
      <p className="tabular-nums text-slate-900">{formatMoney(contractValue)}</p>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct * 100}%` }} />
      </div>
      <p className="mt-0.5 text-[11px] text-slate-500">{formatPct(pct)} collected</p>
    </div>
  );
}

const Outstanding = ({ r }: { r: ClientListRow }) =>
  r.money.awaiting > 0 ? <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium tabular-nums text-amber-800">{formatMoney(r.money.awaiting)}</span> : <span className="text-slate-300">—</span>;

const Pipeline = ({ r, dealValues }: { r: ClientListRow; dealValues: boolean }) =>
  r.openDeals > 0 ? (
    <span className="tabular-nums text-slate-900">
      {dealValues ? (
        <>
          {formatMoney(r.openValue)} <span className="text-xs text-slate-500">· {plural(r.openDeals, "deal")}</span>
        </>
      ) : (
        plural(r.openDeals, "deal")
      )}
    </span>
  ) : (
    <span className="text-slate-300">—</span>
  );

/** The Clients list: live search, filters, sortable columns and totals for what's shown. */
export function ClientsTable({
  rows,
  initial,
  ownMoneyOnly = false,
  dealValues = true,
}: {
  rows: ClientListRow[];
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
  const totals = clientTotals(shown);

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

  const stat = (label: string, value: string, sub?: string) => (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white px-4 py-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 truncate text-lg font-bold tabular-nums text-slate-900">{value}</p>
      {sub && <p className="truncate text-[11px] text-slate-500">{sub}</p>}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="Totals for the clients shown">
        {stat("Clients", String(totals.clients), filtersOn ? `of ${rows.length}` : undefined)}
        {stat("Contract value", formatMoney(totals.contract))}
        {stat("Collected", formatMoney(totals.collected), totals.contract ? `${formatPct(totals.collected / totals.contract)} of the contract value` : undefined)}
        {stat("Outstanding", formatMoney(totals.outstanding), "invoiced, not paid yet")}
        <div className="col-span-2 md:col-span-1">{dealValues ? stat("Open pipeline", formatMoney(totals.openValue), plural(totals.openDeals, "open deal")) : stat("Open deals", String(totals.openDeals))}</div>
      </div>
      {ownMoneyOnly && (
        <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-xs text-blue-900">
          Contract value, collected and outstanding are for the projects you manage. Projects counts and open deals include everything.
        </p>
      )}

      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-3">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name or industry"
            aria-label="Search clients"
            className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm sm:w-64"
          />
          <div role="group" aria-label="Show" className="flex flex-wrap gap-1.5">
            {CLIENT_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={show === f.key}
                onClick={() => setShow(f.key)}
                className={clsx(
                  "rounded-full border px-3 py-1 text-xs font-medium",
                  show === f.key ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                )}
              >
                {f.label} <span className={show === f.key ? "text-slate-300" : "text-slate-400"}>{counts[f.key]}</span>
              </button>
            ))}
          </div>
        </div>

        {shown.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-500">{rows.length === 0 ? "No clients yet. They're added when a project or deal names one." : "No client matches."}</p>
            {filtersOn && (
              <button type="button" onClick={reset} className="mt-2 text-xs font-medium text-blue-700 hover:underline">
                Clear search and filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Phone: one card per client */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {shown.map((r) => (
                <li key={r.id}>
                  <Link href={`/clients/${r.id}`} className="block space-y-1.5 p-3 hover:bg-slate-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate font-medium text-blue-700">{r.name}</span>
                      <KindBadge r={r} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {[r.industry, r.projects ? `${r.active} active of ${plural(r.projects, "project")}` : null].filter(Boolean).join(" · ") || "No projects"}
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                      {r.money.contractValue > 0 && (
                        <span>
                          {formatMoney(r.money.contractValue)} · {formatPct(r.money.collected / r.money.contractValue)} collected
                        </span>
                      )}
                      {r.money.awaiting > 0 && <span className="font-medium text-amber-800">{formatMoney(r.money.awaiting)} outstanding</span>}
                      {r.openDeals > 0 && (
                        <span>
                          {dealValues ? `${formatMoney(r.openValue)} in ${plural(r.openDeals, "open deal")}` : plural(r.openDeals, "open deal")}
                        </span>
                      )}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>

            {/* Wider screens: a sortable table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100">
                    {COLUMNS.map((c) => {
                      const active = sort.key === c.key;
                      return (
                        <th
                          key={c.key}
                          scope="col"
                          aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}
                          className={clsx("px-4 py-2 text-xs font-medium uppercase tracking-wide text-slate-500", c.right ? "text-right" : "text-left", c.className)}
                        >
                          <button type="button" onClick={() => sortBy(c.key)} className={clsx("inline-flex items-center gap-1 uppercase hover:text-slate-800", active && "text-slate-900")}>
                            {c.key === "pipeline" && !dealValues ? "Open deals" : c.label}
                            <span aria-hidden className={active ? "" : "text-slate-300"}>
                              {active ? (sort.dir === "asc" ? "↑" : "↓") : "↕"}
                            </span>
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((r) => (
                    <tr key={r.id} className="cursor-pointer align-top hover:bg-slate-50/80" onClick={(e) => !(e.target as HTMLElement).closest("a") && router.push(`/clients/${r.id}`)}>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <Link href={`/clients/${r.id}`} className="font-medium text-blue-700 hover:underline">
                            {r.name}
                          </Link>
                          <KindBadge r={r} />
                        </div>
                        {r.industry && <p className="text-xs text-slate-500">{r.industry}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700">
                        {r.projects ? (
                          <>
                            {r.active} <span className="text-slate-400">/ {r.projects}</span>
                            <p className="text-[11px] text-slate-400">active / all</p>
                          </>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Contract r={r} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Outstanding r={r} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        <Pipeline r={r} dealValues={dealValues} />
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3 text-right text-xs text-slate-500 xl:table-cell">{agoLabel(r.lastUpdated, now) ?? <span className="text-slate-300">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      <p className="text-xs text-slate-500">
        Outstanding = invoiced, not paid yet. {dealValues ? <>Open pipeline = open presales deals, in USD at the portal&apos;s dollar rate. </> : null}Deleted projects and deals aren&apos;t counted; projects and deals with no client
        named aren&apos;t on this list.
      </p>
    </div>
  );
}
