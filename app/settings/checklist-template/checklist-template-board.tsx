"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { StatTile } from "@/components/ui/stat-tile";
import {
  IconFileText,
  IconLayers,
  IconClipboardList,
  IconCheckCircle,
  IconGauge,
  IconFolder,
  IconSearch,
  IconExpand,
  IconChevronDown,
} from "@/components/layout/icons";
import type { ChecklistType } from "@/lib/checklist-types";
import { TemplateItemRow, type OwnerRoleOption, type TemplateItemRowData } from "./template-item-row";
import { AddTemplateItemButton } from "./add-template-item-button";

export type TemplateItemWithStage = TemplateItemRowData & { stage: string };
export type BoardType = { key: ChecklistType; label: string; stages: readonly string[] };

function sectionKey(type: ChecklistType, stage: string): string {
  return `${type}::${stage}`;
}

// Each checklist type gets its own color identity in the tab row — plain
// literal class strings (not template-built) so Tailwind's scanner picks
// them all up. Kept local to this page rather than added to lib/colors.ts:
// this is a tab-row accent, not a status/semantic color used elsewhere.
const TYPE_COLORS: Record<ChecklistType, { icon: string; activeText: string; activeBorder: string }> = {
  PM: { icon: "text-brand-500", activeText: "text-brand-600", activeBorder: "border-brand-600" },
  DELIVERY_QA: { icon: "text-brand-500", activeText: "text-brand-600", activeBorder: "border-brand-600" },
  DEVOPS: { icon: "text-violet-500", activeText: "text-violet-600", activeBorder: "border-violet-600" },
  CREATIVE_XR: { icon: "text-risk-500", activeText: "text-risk-600", activeBorder: "border-risk-600" },
  DEV: { icon: "text-warn-500", activeText: "text-warn-600", activeBorder: "border-warn-600" },
};

// Rotates per section (by position, not tied to any meaning) purely so a
// long section list isn't a wall of identical indigo badges — the "eye
// refreshing" ask. Milestone-set pills stay green everywhere (see below):
// that color is semantic ("done"/"covered"), not decorative, so it doesn't
// join the rotation. Left-border uses an inline hex (see StatTile's own
// accentColor for why: a `border-l-{color}` utility can lose to the
// element's own `border-slate-200` shorthand depending on Tailwind's
// generated CSS order — inline style always wins).
const SECTION_PALETTE = [
  { hex: "#3b82f6", badgeBg: "bg-brand-100", badgeText: "text-brand-700", pillBg: "bg-brand-50", pillText: "text-brand-700" },
  { hex: "#8b5cf6", badgeBg: "bg-violet-100", badgeText: "text-violet-700", pillBg: "bg-violet-50", pillText: "text-violet-700" },
  { hex: "#f43f5e", badgeBg: "bg-risk-100", badgeText: "text-risk-700", pillBg: "bg-risk-50", pillText: "text-risk-700" },
  { hex: "#f59e0b", badgeBg: "bg-warn-100", badgeText: "text-warn-700", pillBg: "bg-warn-50", pillText: "text-warn-700" },
  { hex: "#10b981", badgeBg: "bg-good-100", badgeText: "text-good-700", pillBg: "bg-good-50", pillText: "text-good-700" },
  { hex: "#06b6d4", badgeBg: "bg-cyan-100", badgeText: "text-cyan-700", pillBg: "bg-cyan-50", pillText: "text-cyan-700" },
  { hex: "#6366f1", badgeBg: "bg-brand-100", badgeText: "text-brand-700", pillBg: "bg-brand-50", pillText: "text-brand-700" },
  { hex: "#14b8a6", badgeBg: "bg-teal-100", badgeText: "text-teal-700", pillBg: "bg-teal-50", pillText: "text-teal-700" },
] as const;

export function ChecklistTemplateBoard({
  types,
  itemsByType,
  ownerRoles,
}: {
  types: BoardType[];
  itemsByType: Record<ChecklistType, TemplateItemWithStage[]>;
  ownerRoles: OwnerRoleOption[];
}) {
  const [activeKey, setActiveKey] = useState<ChecklistType>(types[0].key);
  const [search, setSearch] = useState("");
  // Every section starts collapsed except each type's first — matches how a
  // long template reads best (skim the section list, drill into one).
  // Keyed by type+stage so switching tabs doesn't lose what you expanded
  // elsewhere.
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => new Set(types.filter((t) => t.stages.length > 0).map((t) => sectionKey(t.key, t.stages[0])))
  );

  const activeType = types.find((t) => t.key === activeKey) ?? types[0];
  const activeItems = useMemo(() => itemsByType[activeType.key] ?? [], [itemsByType, activeType.key]);

  const itemsByStage = useMemo(() => {
    const map = new Map<string, TemplateItemWithStage[]>();
    for (const item of activeItems) {
      const list = map.get(item.stage) ?? [];
      list.push(item);
      map.set(item.stage, list);
    }
    return map;
  }, [activeItems]);

  const q = search.trim().toLowerCase();
  // Searching filters which sections show at all (not just which items
  // inside them) — a section matches if its own name matches, or any item
  // in it does. Matches are always shown expanded regardless of the manual
  // open/closed state, which is restored once the search is cleared.
  const visibleStages = q
    ? activeType.stages.filter((stage) => {
        if (stage.toLowerCase().includes(q)) return true;
        return (itemsByStage.get(stage) ?? []).some((item) => item.itemText.toLowerCase().includes(q));
      })
    : activeType.stages;

  const allActiveOpen = activeType.stages.every((stage) => openSections.has(sectionKey(activeType.key, stage)));

  function toggleSection(stage: string) {
    const key = sectionKey(activeType.key, stage);
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleExpandAll() {
    setOpenSections((prev) => {
      const next = new Set(prev);
      for (const stage of activeType.stages) {
        const key = sectionKey(activeType.key, stage);
        if (allActiveOpen) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  const sectionsCount = activeType.stages.length;
  const itemsCount = activeItems.length;
  // Due-rule coverage: one-off items with an automatic due date, which the
  // New Project wizard and Setup tab schedule (recurring items never get one).
  const withDueRule = activeItems.filter((item) => item.dueAnchor).length;
  const oneOffCount = activeItems.filter((item) => !item.isRecurring).length;
  const dueCoveragePct = useMemo(() => (oneOffCount ? (withDueRule / oneOffCount) * 100 : 0), [withDueRule, oneOffCount]);
  // Most one-off items should get a date on their own: green from 90%, amber from 60%, red below.
  const coverageTone = dueCoveragePct >= 90 ? "good" : dueCoveragePct >= 60 ? "warn" : "risk";

  return (
    <div className="space-y-4">
      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {types.map((t) => {
          const active = t.key === activeType.key;
          const colors = TYPE_COLORS[t.key];
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveKey(t.key)}
              className={clsx(
                "inline-flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors",
                active ? clsx(colors.activeBorder, colors.activeText) : "border-transparent text-slate-500 hover:text-slate-800 hover:border-slate-300"
              )}
            >
              <IconFileText className={clsx("h-4 w-4 shrink-0", active ? colors.activeText : colors.icon)} />
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* grid-cols-1 below sm rather than the 2-up pattern used elsewhere
          (e.g. Delivery Tasks' 4 tiles) — 5 tiles in 2 columns leaves an
          awkward 3/2 split, and the sidebar's fixed 240px width (it doesn't
          collapse on narrow screens anywhere in the app) already eats most
          of a phone's viewport, so even 2 columns here get too cramped to
          read; full-width single-column tiles stay legible. */}
      <div className="grid grid-cols-1 sm:grid-cols-5 gap-4">
        <StatTile
          icon={<IconLayers />}
          iconWrapClass="bg-brand-100 text-brand-700"
          accentColor="#3B82F6"
          label="Sections"
          value={String(sectionsCount)}
        />
        <StatTile
          icon={<IconClipboardList />}
          iconWrapClass="bg-slate-100 text-slate-600"
          accentColor="#94A3B8"
          label="Checklist Items"
          value={String(itemsCount)}
        />
        <StatTile
          icon={<IconCheckCircle />}
          iconWrapClass="bg-good-100 text-good-700"
          accentColor="#10B981"
          label="With a Due Rule"
          value={String(withDueRule)}
        />
        <StatTile
          icon={<IconGauge />}
          iconWrapClass={COVERAGE_LOOK[coverageTone].icon}
          accentColor={COVERAGE_LOOK[coverageTone].edge}
          label="Due-Date Coverage"
          nowrap
          value={`${dueCoveragePct.toFixed(0)}%`}
        />
        <StatTile
          icon={<IconFolder />}
          iconWrapClass="bg-slate-100 text-slate-600"
          accentColor="#94A3B8"
          label="Templates"
          value={String(types.length)}
        />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">{activeType.label}</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleExpandAll}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:border-slate-300 hover:text-slate-900"
            >
              <IconExpand className="h-3.5 w-3.5" />
              {allActiveOpen ? "Collapse All" : "Expand All"}
            </button>
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search sections or items…"
                className="w-56 rounded-md border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
            </div>
          </div>
        </div>

        {visibleStages.length === 0 && (
          <p className="text-sm text-slate-400 py-4 text-center">No sections or items match &quot;{search}&quot;.</p>
        )}

        {visibleStages.map((stage) => {
          const items = itemsByStage.get(stage) ?? [];
          const datedInSection = items.filter((item) => item.dueAnchor).length;
          const isOpen = q ? true : openSections.has(sectionKey(activeType.key, stage));
          // Section number reflects this type's fixed stage order, not its
          // position in the (possibly search-filtered) visible list.
          const sectionNumber = activeType.stages.indexOf(stage) + 1;
          const palette = SECTION_PALETTE[(sectionNumber - 1) % SECTION_PALETTE.length];

          return (
            <div
              key={stage}
              className="rounded-lg border border-slate-200 overflow-hidden"
              style={{ borderLeftColor: palette.hex, borderLeftWidth: 4 }}
            >
              <button
                type="button"
                onClick={() => toggleSection(stage)}
                className="w-full flex flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
              >
                <span
                  className={clsx(
                    "flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                    palette.badgeBg,
                    palette.badgeText
                  )}
                >
                  {sectionNumber}
                </span>
                <span className="font-semibold text-slate-900">{stage}</span>
                <span className={clsx("rounded-full px-2 py-0.5 text-xs font-medium", palette.pillBg, palette.pillText)}>
                  {items.length} item{items.length === 1 ? "" : "s"}
                </span>
                <span className="ml-auto flex items-center gap-3">
                  <span className="rounded-full bg-good-50 px-2.5 py-0.5 text-xs font-medium text-good-700 whitespace-nowrap">
                    {datedInSection} with a due date
                  </span>
                  <IconChevronDown className={clsx("h-4 w-4 shrink-0 text-slate-400 transition-transform", isOpen && "rotate-180")} />
                </span>
              </button>
              {isOpen && (
                <div className="overflow-x-auto border-t border-slate-100">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200 bg-slate-50">
                        <th className="px-4 py-2.5 w-12">#</th>
                        <th className="px-4 py-2.5">Item Text</th>
                        <th className="px-4 py-2.5 w-28">Type</th>
                        <th className="px-4 py-2.5 w-28">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((item, itemIdx) => (
                        <TemplateItemRow
                          key={item.id}
                          item={item}
                          index={`${sectionNumber}.${itemIdx + 1}`}
                          isFirst={itemIdx === 0}
                          isLast={itemIdx === items.length - 1}
                          ownerRoles={ownerRoles}
                        />
                      ))}
                      <tr>
                        <td colSpan={5} className="px-4 py-2.5">
                          <AddTemplateItemButton type={activeType.key} stage={stage} />
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const COVERAGE_LOOK = {
  good: { icon: "bg-good-100 text-good-700", edge: "#10B981" },
  warn: { icon: "bg-warn-100 text-warn-700", edge: "#F59E0B" },
  risk: { icon: "bg-risk-100 text-risk-700", edge: "#DC2626" },
} as const;
