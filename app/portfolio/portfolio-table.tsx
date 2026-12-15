"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { formatMoney, formatShortDate, formatDateTime, initials } from "@/lib/format";
import { RAG_COLORS, RAG_LABELS } from "@/lib/rag";
import { INDEX_BAND_COLORS, indexBand, avatarColorFromString } from "@/lib/colors";
import { IconSearch, IconDotsVertical, IconChevronDown, IconX } from "@/components/layout/icons";
import type { PortfolioRow, PortfolioSummary, FinancialStatus } from "@/lib/portfolio-data";
import { StatTile } from "@/components/ui/stat-tile";
import { IconTarget, IconCheckCircle, IconAlertTriangle, IconDollar } from "@/components/layout/icons";

type Tab = "ALL" | "ACTIVE" | "ATTENTION" | "CRITICAL" | "AT_RISK" | "NO_DATA" | "HEALTHY" | "COMPLETED";
const TAB_LABEL: Record<Tab, string> = {
  ACTIVE: "Active",
  ATTENTION: "Needs attention",
  CRITICAL: "Critical",
  AT_RISK: "At Risk",
  NO_DATA: "No data yet",
  HEALTHY: "Healthy",
  COMPLETED: "Completed",
  ALL: "All (incl. archived)",
};

function matchesTab(r: PortfolioRow, tab: Tab): boolean {
  switch (tab) {
    case "ALL":
      return true;
    case "ACTIVE":
      return r.status === "ACTIVE";
    case "HEALTHY":
      return r.status === "ACTIVE" && r.rag === "GREEN";
    case "ATTENTION":
      return r.status === "ACTIVE" && (r.rag === "RED" || r.rag === "AMBER");
    case "NO_DATA":
      return r.status === "ACTIVE" && r.rag === "NONE";
    // Same ACTIVE-only scope as the summary counts in buildPortfolioData —
    // an archived project has no live health to be at risk/critical with.
    case "AT_RISK":
      return r.status === "ACTIVE" && r.rag === "AMBER";
    case "CRITICAL":
      return r.status === "ACTIVE" && r.rag === "RED";
    case "COMPLETED":
      return r.stage === "Completed";
  }
}

const FINANCIAL_STATUS_LABEL: Record<FinancialStatus, string> = {
  NOT_INVOICED: "Not Invoiced",
  OUTSTANDING: "Outstanding",
  PAID: "Fully Paid",
};

type RiskFilter = "ALL" | "HAS_RISKS" | "NO_RISKS";
type DateRange = "ALL" | "7" | "30" | "90";
type SortKey = "health" | "progress" | "contractValue" | "spi" | "effort" | "risks" | "nextMilestone" | "updatedAt";
type SortDir = "asc" | "desc";

// Columns a viewer can switch on. Project, Health and the row menu are always
// there; the default set is what a manager scans for — who runs it, how it's
// doing, how far along, on schedule, what's next. The rest is one click away
// (Columns), and the choice is remembered in this browser.
type ColKey = "client" | "pm" | "stage" | "progress" | "contract" | "spi" | "effort" | "risks" | "next" | "updated";
const COLUMNS: { key: ColKey; label: string }[] = [
  { key: "client", label: "Client" },
  { key: "pm", label: "PM" },
  { key: "stage", label: "Stage" },
  { key: "progress", label: "Progress" },
  { key: "contract", label: "Contract value" },
  { key: "spi", label: "SPI" },
  { key: "effort", label: "Effort Index" },
  { key: "risks", label: "Open risks" },
  { key: "next", label: "Next milestone" },
  { key: "updated", label: "Last updated" },
];
const DEFAULT_COLUMNS: ColKey[] = ["pm", "progress", "spi", "next"];
const COLUMNS_STORAGE_KEY = "portfolio:columns";

const HEALTH_RANK: Record<PortfolioRow["rag"], number> = { RED: 3, AMBER: 2, NONE: 1, GREEN: 0 };

function compareRows(a: PortfolioRow, b: PortfolioRow, key: SortKey): number {
  switch (key) {
    case "health":
      return HEALTH_RANK[a.rag] - HEALTH_RANK[b.rag];
    case "progress":
      return a.progress - b.progress;
    case "contractValue":
      return a.contractValue - b.contractValue;
    case "spi":
      return (a.latestSpi ?? -1) - (b.latestSpi ?? -1);
    case "effort":
      return (a.effortIndex ?? -1) - (b.effortIndex ?? -1);
    case "risks":
      return a.openRisks - b.openRisks;
    case "nextMilestone":
      return (a.nextMilestone?.date.getTime() ?? Infinity) - (b.nextMilestone?.date.getTime() ?? Infinity);
    case "updatedAt":
      return a.updatedAt.getTime() - b.updatedAt.getTime();
  }
}

export function PortfolioClient({
  rows,
  summary,
  middleContent,
}: {
  rows: PortfolioRow[];
  summary: PortfolioSummary;
  middleContent: React.ReactNode;
}) {
  // Same default scope as every headline figure: active projects.
  const [tab, setTab] = useState<Tab>("ACTIVE");
  const [pmFilter, setPmFilter] = useState("ALL");
  const [clientFilter, setClientFilter] = useState("ALL");
  const [stageFilter, setStageFilter] = useState("ALL");
  const [financialFilter, setFinancialFilter] = useState<"ALL" | FinancialStatus>("ALL");
  const [riskFilter, setRiskFilter] = useState<RiskFilter>("ALL");
  const [dateRange, setDateRange] = useState<DateRange>("ALL");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir } | null>(null);
  const [cols, setCols] = useState<ColKey[]>(DEFAULT_COLUMNS);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLUMNS_STORAGE_KEY) ?? "null");
      if (Array.isArray(saved)) setCols(saved.filter((k): k is ColKey => COLUMNS.some((c) => c.key === k)));
    } catch {
      // nothing saved or unreadable — keep the default set
    }
  }, []);

  function toggleCol(key: ColKey) {
    setCols((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try {
        localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore — still applies for this visit
      }
      return next;
    });
  }
  const show = (key: ColKey) => cols.includes(key);

  const attention = summary.critical + summary.atRisk;

  function selectTab(next: Tab) {
    setTab(next);
    document.getElementById("project-portfolio")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const pmOptions = useMemo(() => Array.from(new Set(rows.map((r) => r.pmName).filter((v): v is string => !!v))).sort(), [rows]);
  const clientOptions = useMemo(() => Array.from(new Set(rows.map((r) => r.client).filter((v): v is string => !!v))).sort(), [rows]);
  const stageOptions = useMemo(() => Array.from(new Set(rows.map((r) => r.stage))).sort(), [rows]);

  const q = search.trim().toLowerCase();
  const now = Date.now();
  const rangeDays = dateRange === "ALL" ? null : Number(dateRange);

  const filtered = rows
    .filter((r) => matchesTab(r, tab))
    .filter((r) => pmFilter === "ALL" || r.pmName === pmFilter)
    .filter((r) => clientFilter === "ALL" || r.client === clientFilter)
    .filter((r) => stageFilter === "ALL" || r.stage === stageFilter)
    .filter((r) => financialFilter === "ALL" || r.financialStatus === financialFilter)
    .filter((r) => riskFilter === "ALL" || (riskFilter === "HAS_RISKS" ? r.openRisks > 0 : r.openRisks === 0))
    .filter((r) => rangeDays == null || now - r.updatedAt.getTime() <= rangeDays * 86400000)
    .filter((r) => !q || r.name.toLowerCase().includes(q) || (r.client ?? "").toLowerCase().includes(q) || (r.pmName ?? "").toLowerCase().includes(q));

  const sorted = sort ? [...filtered].sort((a, b) => (compareRows(a, b, sort.key) * (sort.dir === "asc" ? 1 : -1))) : filtered;

  const tabCount = (t: Tab) => rows.filter((r) => matchesTab(r, t)).length;

  const activeFilters: { label: string; onClear: () => void }[] = [];
  if (tab !== "ACTIVE") activeFilters.push({ label: TAB_LABEL[tab], onClear: () => setTab("ACTIVE") });
  if (pmFilter !== "ALL") activeFilters.push({ label: `PM: ${pmFilter}`, onClear: () => setPmFilter("ALL") });
  if (clientFilter !== "ALL") activeFilters.push({ label: `Client: ${clientFilter}`, onClear: () => setClientFilter("ALL") });
  if (stageFilter !== "ALL") activeFilters.push({ label: `Stage: ${stageFilter}`, onClear: () => setStageFilter("ALL") });
  if (financialFilter !== "ALL") activeFilters.push({ label: FINANCIAL_STATUS_LABEL[financialFilter], onClear: () => setFinancialFilter("ALL") });
  if (riskFilter !== "ALL") activeFilters.push({ label: riskFilter === "HAS_RISKS" ? "Has Open Risks" : "No Open Risks", onClear: () => setRiskFilter("ALL") });
  if (dateRange !== "ALL") activeFilters.push({ label: `Updated in last ${dateRange}d`, onClear: () => setDateRange("ALL") });

  function clearAll() {
    setTab("ACTIVE");
    setPmFilter("ALL");
    setClientFilter("ALL");
    setStageFilter("ALL");
    setFinancialFilter("ALL");
    setRiskFilter("ALL");
    setDateRange("ALL");
    setSearch("");
  }

  return (
    <>
      {/* Headline — active projects only, each figure once */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiCard onClick={() => selectTab("ACTIVE")} active={tab === "ACTIVE"}>
          <StatTile
            icon={<IconTarget />}
            iconWrapClass="bg-blue-50 text-blue-600"
            label="Active projects"
            value={String(summary.activeProjects)}
            accentColor="#3B82F6"
            subtitle={<HealthSplit summary={summary} />}
          />
        </KpiCard>
        <KpiCard onClick={() => selectTab("ATTENTION")} active={tab === "ATTENTION"}>
          <StatTile
            icon={<IconAlertTriangle />}
            iconWrapClass={attention ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-600"}
            label="Needs attention"
            value={String(attention)}
            valueColor={attention ? RAG_COLORS.RED.text : undefined}
            accentColor={attention ? "#DC2626" : "#16A34A"}
            subtitle={attention ? `${summary.critical} critical · ${summary.atRisk} at risk` : "None critical or at risk"}
          />
        </KpiCard>
        <KpiCard onClick={() => document.getElementById("billing")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          <StatTile
            icon={<IconDollar />}
            iconWrapClass="bg-indigo-50 text-indigo-600"
            label="Contract value"
            value={formatMoney(summary.totalContractValue)}
            accentColor="#6366F1"
            subtitle={`${formatMoney(summary.collected)} collected${summary.outstanding ? ` · ${formatMoney(summary.outstanding)} awaiting` : ""}`}
            nowrap
          />
        </KpiCard>
        <KpiCard onClick={() => document.getElementById("billing")?.scrollIntoView({ behavior: "smooth", block: "start" })}>
          <StatTile
            icon={<IconDollar />}
            iconWrapClass="bg-emerald-50 text-emerald-600"
            label="To invoice, next 90 days"
            value={summary.billing.dueSoonCount ? formatMoney(summary.billing.dueSoonAmount) : "—"}
            accentColor="#10B981"
            subtitle={
              summary.billing.dueSoonCount
                ? `${summary.billing.dueSoonCount} tranche${summary.billing.dueSoonCount === 1 ? "" : "s"}${summary.billing.ready.amount ? ` · ${formatMoney(summary.billing.ready.amount)} ready now` : ""}`
                : "Nothing dated in the window"
            }
          />
        </KpiCard>
        <div className="col-span-2 lg:col-span-1">
          <StatTile
            icon={<IconCheckCircle />}
            iconWrapClass="bg-slate-100 text-slate-600"
            label="Avg. SPI"
            value={summary.avgSpi != null ? summary.avgSpi.toFixed(2) : "—"}
            valueColor={summary.avgSpi != null ? INDEX_BAND_COLORS[indexBand(summary.avgSpi)].text : undefined}
            accentColor="#94A3B8"
            subtitle={summary.spiProjects ? `closed sprints, ${summary.spiProjects} project${summary.spiProjects === 1 ? "" : "s"}` : "No closed sprints yet"}
          />
        </div>
      </div>

      {middleContent}

      {/* Project Portfolio */}
      <div id="project-portfolio" className="scroll-mt-4">
        <h2 className="text-lg font-semibold text-slate-900 mb-3">Project Portfolio</h2>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={clsx(
                  "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap",
                  tab === t ? "bg-slate-900 text-white border-slate-900" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
                )}
              >
                {TAB_LABEL[t]} <span className={tab === t ? "text-slate-300" : "text-slate-400"}>({tabCount(t)})</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect label="PM" value={pmFilter} onChange={setPmFilter} options={pmOptions} />
            <FilterSelect label="Client" value={clientFilter} onChange={setClientFilter} options={clientOptions} />
            <FilterSelect label="Stage" value={stageFilter} onChange={setStageFilter} options={stageOptions} />
            <FilterSelect
              label="Financial"
              value={financialFilter}
              onChange={(v) => setFinancialFilter(v as "ALL" | FinancialStatus)}
              options={["NOT_INVOICED", "OUTSTANDING", "PAID"]}
              renderOption={(v) => FINANCIAL_STATUS_LABEL[v as FinancialStatus]}
            />
            <FilterSelect
              label="Risk"
              value={riskFilter}
              onChange={(v) => setRiskFilter(v as RiskFilter)}
              options={["HAS_RISKS", "NO_RISKS"]}
              renderOption={(v) => (v === "HAS_RISKS" ? "Has Open Risks" : "No Open Risks")}
            />
            <FilterSelect
              label="Updated"
              value={dateRange}
              onChange={(v) => setDateRange(v as DateRange)}
              options={["7", "30", "90"]}
              renderOption={(v) => `Last ${v} days`}
            />
            <div className="ml-auto flex items-center gap-2">
            <ColumnsMenu cols={cols} onToggle={toggleCol} />
            <div className="relative">
              <IconSearch className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search projects…"
                className="w-56 rounded-md border border-slate-200 pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
              />
            </div>
            </div>
          </div>

          {activeFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md bg-slate-50 border border-slate-200 px-2.5 py-1.5">
              <span className="text-xs text-slate-500">Filtered by:</span>
              {activeFilters.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1 rounded-full bg-white border border-slate-200 px-2 py-0.5 text-xs text-slate-600">
                  {f.label}
                  <button type="button" onClick={f.onClear} aria-label={`Clear ${f.label}`} className="text-slate-400 hover:text-slate-700">
                    <IconX className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <button type="button" onClick={clearAll} className="ml-1 text-xs font-medium text-indigo-600 hover:text-indigo-700">
                Clear all
              </button>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400 border-b border-slate-100 bg-slate-50">
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Project</th>
                  {show("client") && <th className="px-3 py-2.5 font-medium whitespace-nowrap">Client</th>}
                  {show("pm") && <th className="px-3 py-2.5 font-medium whitespace-nowrap">PM</th>}
                  {show("stage") && <th className="px-3 py-2.5 font-medium whitespace-nowrap">Stage</th>}
                  <SortableHeader label="Health" sortKey="health" sort={sort} setSort={setSort} />
                  {show("progress") && <SortableHeader label="Progress" sortKey="progress" sort={sort} setSort={setSort} />}
                  {show("contract") && <SortableHeader label="Contract Value" sortKey="contractValue" sort={sort} setSort={setSort} />}
                  {show("spi") && <SortableHeader label="SPI" sortKey="spi" sort={sort} setSort={setSort} />}
                  {show("effort") && <SortableHeader label="Effort" sortKey="effort" sort={sort} setSort={setSort} />}
                  {show("risks") && <SortableHeader label="Risks" sortKey="risks" sort={sort} setSort={setSort} />}
                  {show("next") && <SortableHeader label="Next Milestone" sortKey="nextMilestone" sort={sort} setSort={setSort} />}
                  {show("updated") && <SortableHeader label="Last Updated" sortKey="updatedAt" sort={sort} setSort={setSort} />}
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <ProjectRow key={r.id} row={r} show={show} />
                ))}
              </tbody>
            </table>
            {sorted.length === 0 && <p className="text-sm text-slate-400 p-4">No projects match the current filters.</p>}
          </div>
        </div>
      </div>
    </>
  );
}

function KpiCard({ children, onClick, active }: { children: React.ReactNode; onClick?: () => void; active?: boolean }) {
  if (!onClick) return <div className="h-full">{children}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "text-left rounded-xl transition-shadow w-full h-full",
        active ? "ring-2 ring-indigo-400 ring-offset-1 rounded-xl" : "hover:shadow-sm"
      )}
    >
      {children}
    </button>
  );
}

function SortableHeader({
  label,
  sortKey,
  sort,
  setSort,
}: {
  label: string;
  sortKey: SortKey;
  sort: { key: SortKey; dir: SortDir } | null;
  setSort: (s: { key: SortKey; dir: SortDir } | null) => void;
}) {
  const active = sort?.key === sortKey;
  function onClick() {
    if (!active) setSort({ key: sortKey, dir: "desc" });
    else if (sort!.dir === "desc") setSort({ key: sortKey, dir: "asc" });
    else setSort(null);
  }
  return (
    <th className="px-3 py-2.5 font-medium whitespace-nowrap">
      <button type="button" onClick={onClick} className="flex items-center gap-1 hover:text-slate-700">
        {label}
        <IconChevronDown className={clsx("h-3 w-3 transition-transform", active && sort!.dir === "asc" && "rotate-180", !active && "opacity-30")} />
      </button>
    </th>
  );
}

const ROW_ACCENT: Record<PortfolioRow["rag"], string> = { RED: "border-l-rose-500", AMBER: "border-l-amber-400", GREEN: "border-l-transparent", NONE: "border-l-transparent" };

function ProjectRow({ row: r, show }: { row: PortfolioRow; show: (key: ColKey) => boolean }) {
  const ragColor = RAG_COLORS[r.rag];
  const spiColor = r.latestSpi != null ? INDEX_BAND_COLORS[indexBand(r.latestSpi)] : null;
  const effortColor = r.effortIndex != null ? INDEX_BAND_COLORS[indexBand(r.effortIndex)] : null;

  return (
    <tr className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
      {/* A coloured edge on Critical / At Risk rows, so they stand out while scanning. */}
      <td className={clsx("border-l-4 px-3 py-2.5 whitespace-nowrap", r.status === "ARCHIVED" ? "border-l-transparent" : ROW_ACCENT[r.rag])}>
        <Link href={`/projects/${r.id}/dashboard`} prefetch={false} className="font-medium text-slate-800 hover:text-blue-600 hover:underline">
          {r.name}
        </Link>
        {r.status === "ARCHIVED" && (
          <span className="ml-1.5 inline-flex items-center rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">Archived</span>
        )}
        {!show("client") && r.client && <p className="text-xs text-slate-400">{r.client}</p>}
      </td>
      {show("client") && <td className="px-3 py-2.5 text-slate-500 whitespace-nowrap">{r.client || "—"}</td>}
      {show("pm") && <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
        {r.pmName ? (
          <span className="inline-flex items-center gap-1.5">
            <span
              className="flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-semibold text-white shrink-0"
              style={{ backgroundColor: avatarColorFromString(r.pmName) }}
            >
              {initials(r.pmName)}
            </span>
            {r.pmName}
          </span>
        ) : (
          "—"
        )}
      </td>}
      {show("stage") && <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{r.stage}</td>}
      <td className="px-3 py-2.5 whitespace-nowrap">
        {r.status === "ARCHIVED" ? (
          <span className="text-slate-400">—</span>
        ) : (
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
            style={{ backgroundColor: ragColor.bg, color: ragColor.text }}
            title={r.healthReasons.join(" · ") || "No issues found"}
          >
            {RAG_LABELS[r.rag]}
          </span>
        )}
      </td>
      {show("progress") && <td className="px-3 py-2.5 whitespace-nowrap">
        {/* Governance (checklist) bar + Delivery (story points) figure — the
            two named progress numbers every page uses (lib/project-health.ts). */}
        <div className="flex items-center gap-2 w-32" title="Governance: checklist items completed">
          <span className="text-[10px] text-slate-400 w-6 shrink-0">Gov</span>
          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-slate-800" style={{ width: `${r.progress * 100}%` }} />
          </div>
          <span className="text-xs text-slate-500 shrink-0 w-8 text-right">{Math.round(r.progress * 100)}%</span>
        </div>
        <div className="flex items-center gap-2 w-32 mt-1" title="Delivery: story points done of total WBS points">
          <span className="text-[10px] text-slate-400 w-6 shrink-0">Del</span>
          <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full bg-blue-600" style={{ width: `${(r.deliveryPct ?? 0) * 100}%` }} />
          </div>
          <span className="text-xs text-slate-500 shrink-0 w-8 text-right">{r.deliveryPct != null ? `${Math.round(r.deliveryPct * 100)}%` : "—"}</span>
        </div>
      </td>}
      {show("contract") && <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{formatMoney(r.contractValue)}</td>}
      {show("spi") && <td className="px-3 py-2.5 whitespace-nowrap font-semibold" style={{ color: spiColor?.text }}>
        {r.latestSpi != null ? r.latestSpi.toFixed(2) : "—"}
      </td>}
      {show("effort") && <td className="px-3 py-2.5 whitespace-nowrap font-medium" style={{ color: effortColor?.text }}>
        {r.effortIndex != null ? r.effortIndex.toFixed(2) : "—"}
      </td>}
      {show("risks") && <td className="px-3 py-2.5 whitespace-nowrap">
        <span
          className={clsx(
            "inline-flex items-center justify-center rounded-full min-w-[1.5rem] px-1.5 py-0.5 text-xs font-medium",
            r.openRisks > 0 ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-500"
          )}
        >
          {r.openRisks}
        </span>
      </td>}
      {show("next") && <td className="px-3 py-2.5 whitespace-nowrap" title={r.nextMilestone?.name}>
        {r.nextMilestone ? <NextMilestone name={r.nextMilestone.name} date={r.nextMilestone.date} /> : <span className="text-slate-400">—</span>}
      </td>}
      {show("updated") && <td className="px-3 py-2.5 text-slate-400 whitespace-nowrap" title={formatDateTime(r.updatedAt)}>
        {formatShortDate(r.updatedAt)}
      </td>}
      <td className="px-3 py-2.5 whitespace-nowrap text-right">
        <RowActionsMenu projectId={r.id} />
      </td>
    </tr>
  );
}

function RowActionsMenu({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const links = [
    { label: "View Dashboard", href: `/projects/${projectId}/dashboard` },
    { label: "View Risks", href: `/projects/${projectId}/risks` },
    { label: "View Dependencies", href: `/projects/${projectId}/dependencies` },
    { label: "View Delivery", href: `/projects/${projectId}/delivery` },
  ];

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center justify-center h-7 w-7 rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600"
        aria-label="More actions"
      >
        <IconDotsVertical className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-44 rounded-lg border border-slate-200 bg-white shadow-lg py-1 z-10">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              prefetch={false}
              onClick={() => setOpen(false)}
              className="block px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 hover:text-slate-900"
            >
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  renderOption,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  renderOption?: (v: string) => string;
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={`Filter by ${label}`}
        className="appearance-none rounded-md border border-slate-200 bg-white pl-2.5 pr-7 py-1.5 text-xs font-medium text-slate-600 hover:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-400 cursor-pointer"
      >
        <option value="ALL">{label}: All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {renderOption ? renderOption(o) : o}
          </option>
        ))}
      </select>
      <IconChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400" />
    </div>
  );
}

const HEALTH_SPLIT: { key: "critical" | "atRisk" | "noData" | "healthy"; label: string; color: string }[] = [
  { key: "critical", label: "critical", color: "#DC2626" },
  { key: "atRisk", label: "at risk", color: "#F59E0B" },
  { key: "noData", label: "no data yet", color: "#94A3B8" },
  { key: "healthy", label: "healthy", color: "#16A34A" },
];

function HealthSplit({ summary }: { summary: PortfolioSummary }) {
  const total = HEALTH_SPLIT.reduce((sum, h) => sum + summary[h.key], 0);
  if (!total) return <span>None in progress</span>;
  return (
    <span className="block">
      <span className="mt-1 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
        {HEALTH_SPLIT.map((h) => (summary[h.key] ? <span key={h.key} style={{ width: `${(summary[h.key] / total) * 100}%`, backgroundColor: h.color }} /> : null))}
      </span>
      <span className="mt-1 block">
        {HEALTH_SPLIT.filter((h) => summary[h.key])
          .map((h) => `${summary[h.key]} ${h.label}`)
          .join(" · ")}
      </span>
    </span>
  );
}

/** "Phase 1 MVP" over "Dec 29 · in 14 days", the days in red once it's late. */
function NextMilestone({ name, date }: { name: string; date: Date }) {
  const today = new Date();
  const days = Math.round((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86400000);
  const when = days < 0 ? `${-days}d late` : days === 0 ? "today" : `in ${days}d`;
  return (
    <span className="block max-w-[14rem]">
      <span className="block truncate text-slate-800">{name}</span>
      <span className="text-xs text-slate-400">
        {formatShortDate(date)} · <span className={clsx(days < 0 ? "font-semibold text-rose-600" : days <= 7 ? "font-medium text-amber-700" : "")}>{when}</span>
      </span>
    </span>
  );
}

function ColumnsMenu({ cols, onToggle }: { cols: ColKey[]; onToggle: (key: ColKey) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:border-slate-400"
      >
        Columns <span className="text-slate-400">({cols.length + 2})</span>
        <IconChevronDown className="h-3 w-3 text-slate-400" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          <p className="px-3 py-1 text-[11px] text-slate-400">Project and Health always show</p>
          {COLUMNS.map((c) => (
            <label key={c.key} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-xs text-slate-700 hover:bg-slate-50">
              <input type="checkbox" checked={cols.includes(c.key)} onChange={() => onToggle(c.key)} className="h-3.5 w-3.5 rounded border-slate-300" />
              {c.label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
