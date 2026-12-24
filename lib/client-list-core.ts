// The Clients list and a client's page: what kind of client each one is, the
// list's filters, sorting and totals. Pure, tested in client-list-core.test.ts;
// the money comes from lib/client-summary.ts.

import type { ClientMoney } from "@/lib/client-summary";
import type { InvoiceStanding } from "@/lib/client-dashboard-core";

export type ClientListRow = {
  id: string;
  name: string;
  industry: string | null;
  projects: number;
  active: number;
  money: ClientMoney;
  /** Its unpaid invoices, overdue and due (lib/client-dashboard-core.ts). */
  invoices: InvoiceStanding;
  /** Collected per month, by paid date, aligned with the page's months. */
  collectedByMonth: number[];
  /** Paid money with no paid date: not in collectedByMonth. */
  paidUndated: number;
  openDeals: number;
  openValue: number;
  /** Newest change to any of its projects or deals, ISO; null with neither. */
  lastUpdated: string | null;
};

/** Active client (a live project) · Past client (projects, all archived) · Prospect (deals only) · No work yet. */
export type ClientKind = "active" | "past" | "prospect" | "none";
export const CLIENT_KIND_LABELS: Record<ClientKind, string> = { active: "Active client", past: "Past client", prospect: "Prospect", none: "No work yet" };

export function clientKind(c: { projects: number; active: number; deals: number }): ClientKind {
  if (c.active > 0) return "active";
  if (c.projects > 0) return "past";
  return c.deals > 0 ? "prospect" : "none";
}

export const CLIENT_FILTERS = [
  { key: "all", label: "All" },
  { key: "active", label: "Active clients" },
  { key: "prospects", label: "Prospects" },
  { key: "outstanding", label: "Unpaid invoices" },
  { key: "overdue", label: "Overdue" },
] as const;
export type ClientFilter = (typeof CLIENT_FILTERS)[number]["key"];

const FILTER_TEST: Record<ClientFilter, (r: ClientListRow) => boolean> = {
  all: () => true,
  active: (r) => r.active > 0,
  prospects: (r) => r.projects === 0 && r.openDeals > 0,
  outstanding: (r) => r.money.awaiting > 0,
  overdue: (r) => r.invoices.overdue > 0,
};

export const parseClientFilter = (v: string | null | undefined): ClientFilter => (CLIENT_FILTERS.some((f) => f.key === v) ? (v as ClientFilter) : "all");

/** Search by name or industry, ignoring case and extra spaces. */
export function matchesSearch(r: Pick<ClientListRow, "name" | "industry">, q: string): boolean {
  const k = q.trim().toLowerCase().replace(/\s+/g, " ");
  return !k || r.name.toLowerCase().includes(k) || (r.industry ?? "").toLowerCase().includes(k);
}

/** The rows for a search and a filter, and how many each filter would show for that search. */
export function filterClients(rows: ClientListRow[], q: string, show: ClientFilter): { rows: ClientListRow[]; counts: Record<ClientFilter, number> } {
  const searched = rows.filter((r) => matchesSearch(r, q));
  const counts = Object.fromEntries(CLIENT_FILTERS.map((f) => [f.key, searched.filter(FILTER_TEST[f.key]).length])) as Record<ClientFilter, number>;
  return { rows: searched.filter(FILTER_TEST[show]), counts };
}

export const CLIENT_SORTS = ["name", "projects", "contract", "collected", "outstanding", "tobill", "pipeline", "updated"] as const;
export type ClientSort = (typeof CLIENT_SORTS)[number];
export type SortDir = "asc" | "desc";

/** Sort "outstanding-desc" style values; names sort A→Z by default, figures largest first. */
export function parseClientSort(v: string | null | undefined): { key: ClientSort; dir: SortDir } {
  const [k, d] = (v ?? "").split("-");
  const key = (CLIENT_SORTS as readonly string[]).includes(k) ? (k as ClientSort) : "name";
  const dir: SortDir = d === "asc" || d === "desc" ? d : defaultDir(key);
  return { key, dir };
}
export const defaultDir = (key: ClientSort): SortDir => (key === "name" ? "asc" : "desc");

const SORT_VALUE: Record<Exclude<ClientSort, "name">, (r: ClientListRow) => number> = {
  projects: (r) => r.projects * 1000 + r.active,
  contract: (r) => r.money.contractValue,
  collected: (r) => r.money.collected,
  outstanding: (r) => r.money.awaiting,
  tobill: (r) => r.money.notInvoiced,
  pipeline: (r) => r.openValue,
  updated: (r) => (r.lastUpdated ? Date.parse(r.lastUpdated) : -Infinity),
};

const byName = (a: ClientListRow, b: ClientListRow) => a.name.localeCompare(b.name, "en", { sensitivity: "base" });

/** Sorted copy; ties go by name, A→Z. */
export function sortClients(rows: ClientListRow[], key: ClientSort, dir: SortDir): ClientListRow[] {
  const sign = dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (key === "name") return sign * byName(a, b);
    const va = SORT_VALUE[key](a);
    const vb = SORT_VALUE[key](b);
    return va === vb ? byName(a, b) : sign * (va < vb ? -1 : 1);
  });
}

export type ClientTotals = { clients: number; contract: number; collected: number; outstanding: number; openDeals: number; openValue: number };

export function clientTotals(rows: ClientListRow[]): ClientTotals {
  return rows.reduce<ClientTotals>(
    (t, r) => ({
      clients: t.clients + 1,
      contract: t.contract + r.money.contractValue,
      collected: t.collected + r.money.collected,
      outstanding: t.outstanding + r.money.awaiting,
      openDeals: t.openDeals + r.openDeals,
      openValue: t.openValue + r.openValue,
    }),
    { clients: 0, contract: 0, collected: 0, outstanding: 0, openDeals: 0, openValue: 0 }
  );
}

/** The list's address for a search, filter and sort; the defaults are left out. */
export function clientListQuery(q: string, show: ClientFilter, sort: { key: ClientSort; dir: SortDir }): string {
  const p = new URLSearchParams();
  if (q.trim()) p.set("q", q.trim());
  if (show !== "all") p.set("show", show);
  if (sort.key !== "name" || sort.dir !== "asc") p.set("sort", `${sort.key}-${sort.dir}`);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** "3 days ago", "today", "2 months ago": for when a client last changed. */
export function agoLabel(iso: string | null, now: Date): string | null {
  if (!iso) return null;
  const days = Math.floor((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.parse(iso.slice(0, 10))) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? "a month ago" : `${months} months ago`;
  const years = Math.floor(days / 365);
  return years <= 1 ? "a year ago" : `${years} years ago`;
}

/**
 * Which money columns a client's project table needs: a column that is zero
 * on every project says nothing, so it's left out (the contract always shows).
 */
export function moneyColumns(projects: { money: Pick<ClientMoney, "collected" | "awaiting" | "scheduled" | "unallocated"> }[]): { collected: boolean; outstanding: boolean; notInvoiced: boolean } {
  return {
    collected: projects.some((p) => p.money.collected > 0),
    outstanding: projects.some((p) => p.money.awaiting > 0),
    notInvoiced: projects.some((p) => p.money.scheduled + p.money.unallocated > 0),
  };
}
