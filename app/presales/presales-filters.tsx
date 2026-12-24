"use client";

import { useMemo, useState } from "react";
import { useDealValues } from "./deal-values";
import Link from "next/link";
import clsx from "clsx";
import { formatShortDate, formatDate, formatPct } from "@/lib/format";
import { RAG_COLORS } from "@/lib/rag";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { STAGE_ORDER, STAGE_INFO, formatByCurrency } from "@/lib/presales-stage";
import { closeCountdownLabel, type DealFlags } from "@/lib/presales-pipeline";
import { InlineSelect } from "@/components/ui/inline-edit";
import { PersonPicker } from "@/components/resourcing/person-picker";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { IconSearch, IconCalendar } from "@/components/layout/icons";
import { RowActionsMenu, type RowAction } from "@/components/ui/row-actions-menu";
import { SavedViewsMenu } from "@/components/saved-views/saved-views-menu";
import { ALL, NONE, PAGE_SIZES, STANDARD_VIEWS, openingView, type PageSize, type SavedViewItem, type ViewStates } from "@/lib/saved-views-core";
import { updatePresalesProject, deletePresalesProject, restorePresalesProject, permanentlyDeletePresalesProject } from "./actions";
import type { PresalesOutcome, PresalesStage, PresalesForecastCategory, PresalesCurrency, PresalesLostReason } from "@prisma/client";

export type PresalesCardData = {
  id: string;
  name: string;
  client: string | null;
  estimatedValue: number | null;
  estimatedValueCurrency: PresalesCurrency;
  expectedCloseDate: Date | null;
  outcome: PresalesOutcome;
  stage: PresalesStage;
  dealOwnerPersonId: string | null;
  dealOwnerPerson: { id: string; name: string } | null;
  pocDone: boolean;
  onHold: boolean;
  holdReason: string | null;
  forecastCategory: PresalesForecastCategory | null;
  industry: string | null;
  technology: string | null;
  lostReason: string | null;
  lostReasonCategory: PresalesLostReason | null;
  closedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  wonProject: { id: string; name: string } | null;
  /** At most one: the next open action item (earliest due). */
  actionItems: { id: string; description: string; dueDate: Date | null }[];
  openActionCount: number;
  valueUsd: number;
  winProbability: number;
  flags: DealFlags;
};

const OUTCOME_BADGE: Record<PresalesOutcome, { bg: string; text: string; label: string }> = {
  OPEN: RAG_COLORS.AMBER,
  WON: RAG_COLORS.GREEN,
  LOST: RAG_COLORS.RED,
};

// One combined tooltip for the whole Stage column — unlike the detail page's
// per-field tooltip (which only needs to explain the one stage a deal is
// currently in), a column header isn't tied to a single row's value, so this
// lists all four so a reader doesn't have to open each opportunity to recall
// what "Proposal" vs "Negotiation" means.
const STAGE_LEGEND = STAGE_ORDER.map((s) => `${PRESALES_STAGE_COLORS[s].label}: ${STAGE_INFO[s]}`).join("\n\n");

type SortKey = ViewStates["presales"]["sort"];

function matchesSearch(p: PresalesCardData, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return p.name.toLowerCase().includes(s) || (p.client ?? "").toLowerCase().includes(s) || (p.dealOwnerPerson?.name ?? "").toLowerCase().includes(s);
}

function compareRows(a: PresalesCardData, b: PresalesCardData, key: SortKey): number {
  switch (key) {
    case "value":
      // USD-normalized — a BDT figure would otherwise outrank a far larger USD deal.
      return b.valueUsd - a.valueUsd;
    case "closeDate":
      return (a.expectedCloseDate?.getTime() ?? Infinity) - (b.expectedCloseDate?.getTime() ?? Infinity);
    case "name":
      return a.name.localeCompare(b.name);
    case "updatedAt":
    default:
      return b.updatedAt.getTime() - a.updatedAt.getTime();
  }
}

export function PresalesFilters({
  cards,
  canWrite,
  isAdmin,
  people,
  views,
}: {
  cards: PresalesCardData[];
  canWrite: boolean;
  isAdmin: boolean;
  people: { id: string; name: string }[];
  views: SavedViewItem<"presales">[];
}) {
  const showValues = useDealValues();
  // Deleted deals are for the Super Admin: a view from when this person was one shows the rest.
  const allowed = (v: ViewStates["presales"]) => (v.outcome === "DELETED" && !isAdmin ? { ...v, outcome: "ALL" as const } : v);
  const [view, setView] = useState(() => allowed(openingView(views)?.state ?? STANDARD_VIEWS.presales));
  const { search, outcome: filter, owner: dealOwnerFilter, stage: stageFilter, sort, pageSize } = view;
  const [page, setPage] = useState(1);
  const change = (part: Partial<ViewStates["presales"]>) => {
    setView((v) => ({ ...v, ...part }));
    setPage(1);
  };

  const nonDeleted = useMemo(() => cards.filter((c) => c.deletedAt === null), [cards]);
  const counts = useMemo(
    () => ({
      ALL: nonDeleted.length,
      OPEN: nonDeleted.filter((c) => c.outcome === "OPEN").length,
      WON: nonDeleted.filter((c) => c.outcome === "WON").length,
      LOST: nonDeleted.filter((c) => c.outcome === "LOST").length,
      DELETED: cards.filter((c) => c.deletedAt !== null).length,
    }),
    [cards, nonDeleted]
  );

  // Only owners actually assigned to an opportunity — a dropdown of every
  // Person in the org (most of whom have never owned a deal) would be much
  // less useful here than in People/Resourcing.
  const dealOwners = useMemo(() => {
    const byId = new Map<string, string>();
    for (const c of cards) if (c.dealOwnerPerson) byId.set(c.dealOwnerPerson.id, c.dealOwnerPerson.name);
    return Array.from(byId, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [cards]);
  const hasUnassigned = useMemo(() => cards.some((c) => c.dealOwnerPersonId === null), [cards]);

  const filtered = useMemo(() => {
    const scoped = cards
      .filter((c) => (filter === "DELETED" ? c.deletedAt !== null : c.deletedAt === null))
      .filter((c) => filter === "ALL" || filter === "DELETED" || c.outcome === filter)
      .filter((c) => matchesSearch(c, search))
      .filter((c) => {
        if (dealOwnerFilter === ALL) return true;
        if (dealOwnerFilter === NONE) return c.dealOwnerPersonId === null;
        return c.dealOwnerPersonId === dealOwnerFilter;
      })
      .filter((c) => stageFilter === ALL || c.stage === stageFilter);
    return [...scoped].sort((a, b) => compareRows(a, b, sort));
  }, [cards, filter, search, dealOwnerFilter, stageFilter, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const clampedPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((clampedPage - 1) * pageSize, clampedPage * pageSize);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-100">
        <div className="flex flex-wrap gap-1.5">
          <FilterPill label="All" count={counts.ALL} active={filter === "ALL"} onClick={() => change({ outcome: "ALL" })} />
          <FilterPill label="Open" count={counts.OPEN} active={filter === "OPEN"} onClick={() => change({ outcome: "OPEN" })} />
          <FilterPill label="Won" count={counts.WON} active={filter === "WON"} onClick={() => change({ outcome: "WON" })} />
          <FilterPill label="Lost" count={counts.LOST} active={filter === "LOST"} onClick={() => change({ outcome: "LOST" })} />
          {isAdmin && (
            <FilterPill label="Deleted" count={counts.DELETED} active={filter === "DELETED"} onClick={() => change({ outcome: "DELETED" })} />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <div className="relative w-full sm:w-auto">
            <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => change({ search: e.target.value })}
              placeholder="Search by opportunity, client, or owner…"
              className="w-full sm:w-72 rounded-md border border-slate-300 pl-8 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400"
            />
          </div>
          <select
            value={dealOwnerFilter}
            onChange={(e) => change({ owner: e.target.value })}
            className="rounded-md border border-slate-300 px-2.5 py-2 text-xs text-slate-600"
          >
            <option value={ALL}>All Deal Owners</option>
            {dealOwnerFilter !== ALL && dealOwnerFilter !== NONE && !dealOwners.some((o) => o.id === dealOwnerFilter) && <option value={dealOwnerFilter}>Someone with no deals</option>}
            {dealOwners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
            {(hasUnassigned || dealOwnerFilter === NONE) && <option value={NONE}>No owner</option>}
          </select>
          <select
            value={stageFilter}
            onChange={(e) => change({ stage: e.target.value as ViewStates["presales"]["stage"] })}
            className="rounded-md border border-slate-300 px-2.5 py-2 text-xs text-slate-600"
          >
            <option value={ALL}>All Stages</option>
            {STAGE_ORDER.map((s) => (
              <option key={s} value={s}>
                {PRESALES_STAGE_COLORS[s].label}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => change({ sort: e.target.value as SortKey })}
            className="rounded-md border border-slate-300 px-2.5 py-2 text-xs text-slate-600"
          >
            <option value="updatedAt">Sort by: Last Updated</option>
            {showValues && <option value="value">Sort by: Value</option>}
            <option value="closeDate">Sort by: Close Date</option>
            <option value="name">Sort by: Name</option>
          </select>
          <SavedViewsMenu
            list="presales"
            projectId={null}
            views={views}
            state={view}
            onShow={(v) => {
              setView(allowed(v));
              setPage(1);
            }}
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[960px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">Opportunity</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">Deal Owner</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">
                <span className="inline-flex items-center gap-1">
                  Stage
                  <InfoTooltip text={STAGE_LEGEND} placement="top" />
                </span>
              </th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">{showValues ? "Value" : "Win chance"}</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">Close Date</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap">Next Step</th>
              <th className="px-4 py-2.5 font-medium whitespace-nowrap text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((p) => (
              <PresalesRow key={p.id} p={p} canWrite={canWrite} isAdmin={isAdmin} people={people} />
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="text-sm text-slate-400 p-4">
            {cards.length === 0 ? "No opportunities yet." : search ? `No opportunities match "${search}".` : "No opportunities match this filter."}
          </p>
        )}
      </div>

      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 text-xs text-slate-500">
          <span>
            Showing {(clampedPage - 1) * pageSize + 1} to {Math.min(clampedPage * pageSize, filtered.length)} of {filtered.length} opportunities
          </span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((v) => Math.max(1, v - 1))}
                disabled={clampedPage <= 1}
                className="rounded-md border border-slate-200 px-2 py-1 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              >
                ‹
              </button>
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPage(n)}
                  className={clsx(
                    "min-w-[1.75rem] rounded-md px-2 py-1",
                    n === clampedPage ? "bg-brand-600 text-white" : "border border-slate-200 text-slate-500 hover:bg-slate-50"
                  )}
                >
                  {n}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPage((v) => Math.min(pageCount, v + 1))}
                disabled={clampedPage >= pageCount}
                className="rounded-md border border-slate-200 px-2 py-1 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              >
                ›
              </button>
            </div>
            <select
              value={pageSize}
              onChange={(e) => change({ pageSize: Number(e.target.value) as PageSize })}
              className="rounded-md border border-slate-200 px-2 py-1 text-xs"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n} / page
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
}

function PresalesRow({
  p,
  canWrite,
  isAdmin,
  people,
}: {
  p: PresalesCardData;
  canWrite: boolean;
  isAdmin: boolean;
  people: { id: string; name: string }[];
}) {
  const showValues = useDealValues();
  const isDeleted = p.deletedAt !== null;
  const badge = OUTCOME_BADGE[p.outcome];
  const showClient = p.client && p.client.trim().toLowerCase() !== p.name.trim().toLowerCase();
  const subtitle = [showClient ? p.client : null, p.industry, p.technology].filter(Boolean).join(" · ");
  const next = p.actionItems[0] ?? null;

  const actions: RowAction[] = isDeleted
    ? [
        { label: "Restore", onClick: () => restorePresalesProject(p.id) },
        ...(isAdmin
          ? [{ label: "Delete Permanently", danger: true, confirmMessage: "Permanently delete this presales opportunity? This cannot be undone.", onClick: () => permanentlyDeletePresalesProject(p.id) }]
          : []),
      ]
    : [{ label: "Delete", danger: true, confirmMessage: "Delete this presales opportunity? It can be restored later from the Deleted filter.", onClick: () => deletePresalesProject(p.id) }];

  return (
    <tr className={clsx("border-b border-slate-50 last:border-0 hover:bg-slate-50/60", isDeleted && "opacity-60")}>
      <td className="px-4 py-2.5 max-w-[280px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Link href={`/presales/${p.id}`} prefetch={false} className="font-medium text-slate-800 hover:text-brand-600 hover:underline truncate" title={p.name}>
            {p.name}
          </Link>
          {!isDeleted && p.flags.stale && (
            <span className="shrink-0 rounded-full bg-warn-50 px-1.5 py-0.5 text-[10px] font-semibold text-warn-800" title="No activity for more than the stale threshold">
              Idle {p.flags.idleDays}d
            </span>
          )}
          {!isDeleted && p.onHold && <span className="shrink-0 rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">On hold</span>}
        </div>
        {subtitle && <p className="text-xs text-slate-400 truncate">{subtitle}</p>}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {p.outcome === "OPEN" && canWrite ? (
          <PersonPicker
            personId={p.dealOwnerPersonId}
            legacyText={null}
            people={people}
            onSave={(id) => updatePresalesProject(p.id, { dealOwnerPersonId: id })}
          />
        ) : (
          <span className="text-slate-600">{p.dealOwnerPerson?.name ?? "—"}</span>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {isDeleted ? (
          <span className="inline-flex items-center rounded-full bg-risk-50 text-risk-600 px-2.5 py-0.5 text-xs font-semibold">Deleted</span>
        ) : p.outcome === "OPEN" ? (
          canWrite ? (
            <InlineSelect
              value={p.stage}
              options={STAGE_ORDER}
              renderOption={(s) => PRESALES_STAGE_COLORS[s as PresalesStage].label}
              className="rounded-full border-0 px-2.5 py-0.5 text-xs font-medium"
              style={{ backgroundColor: PRESALES_STAGE_COLORS[p.stage].bg, color: PRESALES_STAGE_COLORS[p.stage].text }}
              onSave={(v) => updatePresalesProject(p.id, { stage: v as PresalesStage })}
            />
          ) : (
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
              style={{ backgroundColor: PRESALES_STAGE_COLORS[p.stage].bg, color: PRESALES_STAGE_COLORS[p.stage].text }}
            >
              {PRESALES_STAGE_COLORS[p.stage].label}
            </span>
          )
        ) : (
          // Stage is meaningless once a deal is closed — show the outcome
          // instead of a stale in-flight stage.
          <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: badge.bg, color: badge.text }}>
            {p.outcome === "WON" ? "Won" : "Lost"}
          </span>
        )}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {showValues && <span className="font-medium text-slate-800">{p.estimatedValue ? formatByCurrency(p.estimatedValue, p.estimatedValueCurrency) : "—"}</span>}
        {p.outcome === "OPEN" && !isDeleted && <span className="block text-[11px] text-slate-400">{formatPct(p.winProbability)} win</span>}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {p.expectedCloseDate ? (
          <span
            className={clsx("inline-flex items-center gap-1.5", p.flags.closeOverdue ? "font-medium text-risk-600" : "text-slate-600")}
            title={`${formatDate(p.expectedCloseDate)}${p.outcome === "OPEN" ? ` — ${closeCountdownLabel(p.flags.closeInDays)}` : ""}`}
          >
            <IconCalendar className={clsx("h-3.5 w-3.5", p.flags.closeOverdue ? "text-risk-500" : "text-slate-400")} />
            {formatShortDate(p.expectedCloseDate)}
          </span>
        ) : (
          <span className="text-slate-400">—</span>
        )}
      </td>
      <td className="px-4 py-2.5 max-w-[240px]">
        {p.outcome !== "OPEN" || isDeleted ? (
          <span className="text-slate-300">—</span>
        ) : next ? (
          <div className="min-w-0">
            <p className="truncate text-slate-700" title={next.description}>
              {next.description}
            </p>
            {next.dueDate && <p className="text-[11px] text-slate-400">due {formatShortDate(next.dueDate)}</p>}
          </div>
        ) : (
          <span className="rounded-full bg-warn-50 px-2 py-0.5 text-[11px] font-semibold text-warn-800">None planned</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-right">{canWrite && <RowActionsMenu actions={actions} />}</td>
    </tr>
  );
}

function FilterPill({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={clsx(
        "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap",
        active ? "bg-brand-600 text-white border-brand-600" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
      )}
    >
      {label} ({count})
    </button>
  );
}
