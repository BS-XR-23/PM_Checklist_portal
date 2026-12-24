"use client";

import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { IconUsers, IconFilter, IconSearch } from "@/components/layout/icons";
import { SectionHeader } from "@/components/ui/section-header";
import { SavedViewsMenu } from "@/components/saved-views/saved-views-menu";
import { PAGE_SIZES, STANDARD_VIEWS, openingView, type PageSize, type SavedViewItem, type ViewStates } from "@/lib/saved-views-core";
import { PersonRow, type PersonRowData } from "./person-row";

type EngagementFilter = ViewStates["people"]["engagement"];
type AccountFilter = ViewStates["people"]["account"];

function matchesSearch(p: PersonRowData, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return p.name.toLowerCase().includes(s) || (p.title ?? "").toLowerCase().includes(s) || (p.email ?? "").toLowerCase().includes(s);
}

function matchesFilter(p: PersonRowData, filter: EngagementFilter): boolean {
  if (filter === "on-project") return p.engagements.length > 0;
  if (filter === "bench") return p.engagements.length === 0;
  return true;
}

function matchesAccountFilter(p: PersonRowData, filter: AccountFilter): boolean {
  if (filter === "linked") return p.linkedUserId !== null;
  if (filter === "unlinked") return p.linkedUserId === null;
  if (filter === "owners-unlinked") return p.linkedUserId === null && p.openOwnedItems > 0;
  return true;
}

// Owns the search/filter/sort/pagination state that the "Quick Filters" card
// (right column) and the "People List" table (main column) both need — the
// two live in different halves of the page grid, so the state has to sit
// above both rather than inside either one.
export function PeopleDirectory({
  statCards,
  addPersonForm,
  rows,
  competencies,
  sidebarBottom,
  canEdit,
  initialSearch = "",
  views,
}: {
  statCards: ReactNode;
  addPersonForm: ReactNode;
  rows: PersonRowData[];
  competencies: { id: string; level: string }[];
  sidebarBottom: ReactNode;
  canEdit: boolean;
  /** From ?q=, when opened from the global search. */
  initialSearch?: string;
  views: SavedViewItem<"people">[];
}) {
  // A search result shows that person, whatever view the list usually opens with.
  const [view, setView] = useState<ViewStates["people"]>(() => (initialSearch ? { ...STANDARD_VIEWS.people, search: initialSearch } : openingView(views)?.state ?? STANDARD_VIEWS.people));
  const { search, engagement: filter, account: accountFilter, pageSize } = view;
  const sortAsc = view.nameOrder === "asc";
  const [page, setPage] = useState(1);
  const change = (part: Partial<ViewStates["people"]>) => {
    setView((v) => ({ ...v, ...part }));
    setPage(1);
  };

  const filtered = useMemo(() => {
    const matched = rows.filter(
      (p) => matchesSearch(p, search) && matchesFilter(p, filter) && matchesAccountFilter(p, accountFilter)
    );
    return [...matched].sort((a, b) => (sortAsc ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
  }, [rows, search, filter, accountFilter, sortAsc]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const clampedPage = Math.min(page, pageCount);
  const pageRows = filtered.slice((clampedPage - 1) * pageSize, clampedPage * pageSize);

  return (
    // The rates/competencies column only sits beside the list on very wide
    // screens; below that it drops underneath so the people table gets the
    // full width instead of scrolling sideways.
    <div className="grid grid-cols-1 2xl:grid-cols-[1fr_280px] gap-6 items-start">
      <div className="space-y-4 min-w-0">
        {statCards}
        {addPersonForm}

        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border-b border-slate-100">
            <SectionHeader icon={<IconUsers />} iconWrapClass="bg-brand-50 text-brand-600" title="People List" className="" />
            <div className="flex flex-wrap items-center gap-2">
              <IconFilter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={filter}
                onChange={(e) => change({ engagement: e.target.value as EngagementFilter })}
                aria-label="Engagement"
                className="rounded-md border border-slate-300 px-2.5 py-2 text-sm"
              >
                <option value="all">All engagement</option>
                <option value="on-project">On a project</option>
                <option value="bench">Bench (no current project)</option>
              </select>
              <select
                value={accountFilter}
                onChange={(e) => change({ account: e.target.value as AccountFilter })}
                aria-label="Portal account"
                className="rounded-md border border-slate-300 px-2.5 py-2 text-sm"
              >
                <option value="all">With or without an account</option>
                <option value="linked">Has an account</option>
                <option value="unlinked">No account</option>
                <option value="owners-unlinked">Owns open work, no account</option>
              </select>
              <div className="relative">
                <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => change({ search: e.target.value })}
                  placeholder="Search people…"
                  className="w-56 rounded-md border border-slate-300 pl-8 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
              <SavedViewsMenu
                list="people"
                projectId={null}
                views={views}
                state={view}
                onShow={(v) => {
                  setView(v);
                  setPage(1);
                }}
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[980px]">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 w-52">
                    <button type="button" onClick={() => change({ nameOrder: sortAsc ? "desc" : "asc" })} className="inline-flex items-center gap-1 hover:text-slate-700">
                      Name <span className="text-[10px]">{sortAsc ? "▲" : "▼"}</span>
                    </button>
                  </th>
                  <th className="px-4 py-3 w-56">Contact</th>
                  <th className="px-4 py-3 w-48">Portal account</th>
                  <th className="px-4 py-3 w-28">Competency</th>
                  <th className="px-4 py-3 min-w-[180px]">Engagement</th>
                  {canEdit && <th className="px-4 py-3 w-12" />}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((p) => (
                  <PersonRow key={p.id} person={p} competencies={competencies} canEdit={canEdit} />
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <p className="text-sm text-slate-400 p-4">{rows.length === 0 ? "No people in the registry yet." : "No people match the search or filters."}</p>
            )}
          </div>

          {filtered.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-100 text-xs text-slate-500">
              <span>
                Showing {(clampedPage - 1) * pageSize + 1} to {Math.min(clampedPage * pageSize, filtered.length)} of {filtered.length} people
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
                      className={`min-w-[1.75rem] rounded-md px-2 py-1 ${n === clampedPage ? "bg-brand-600 text-white" : "border border-slate-200 text-slate-500 hover:bg-slate-50"}`}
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

        <p className="text-xs text-slate-400">
          Putting a Person on a specific project (role, dates) happens on that project&apos;s Team → Engagement
          tab — Admin or that project&apos;s PM. A person&apos;s Competency is what converts real
          days worked into effort units for the Delivery tab&apos;s Sprint Summary.
        </p>
      </div>

      {/* Side by side under the list; stacked in the right-hand column on very wide screens. */}
      <div className="grid gap-4 items-start md:grid-cols-2 2xl:grid-cols-1">
        {sidebarBottom}
      </div>
    </div>
  );
}
