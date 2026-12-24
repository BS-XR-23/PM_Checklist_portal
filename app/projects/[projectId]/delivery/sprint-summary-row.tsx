"use client";

import { useMemo, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { formatDate, toDateInputValue, compareWbsNumbers } from "@/lib/format";
import { competencyCpi } from "@/lib/calculations";
import { INDEX_BAND_COLORS, indexBand, STATUS_COLORS, avatarColorFromString } from "@/lib/colors";
import { initials } from "@/lib/format";
import { InlinePercent, InlineNumber, InlineText, InlineDate } from "@/components/ui/inline-edit";
import { StatTile } from "@/components/ui/stat-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { RowActionsMenu } from "@/components/ui/row-actions-menu";
import { IconTarget, IconCheckCircle, IconClock, IconChart, IconUsers, IconClipboardList, IconSort } from "@/components/layout/icons";
import { useFieldDraft } from "@/components/ui/use-field-draft";
import { computeDuplicateRefs, DuplicateBadge } from "./duplicate-badge";
import {
  startSprint,
  closeSprint,
  closeSprintWithMoves,
  reopenSprint,
  renameSprint,
  updateSprint,
  setSprintGoal,
  deleteSprint,
  updateWbsTask,
  assignTaskToSprint,
  updateTaskProgress,
  addSprintAllocation,
  updateSprintAllocation,
  deleteSprintAllocation,
} from "./delivery-actions";
import type { RosterPerson } from "./delivery-tasks-table";
import { SprintGoalDraft } from "./sprint-goal-draft";
import { SprintCpiExplain } from "./sprint-cpi-explain";
import { errorText } from "@/lib/user-error";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";
import { confirmAction } from "@/components/ui/confirm-dialog";

// Compact colored badge for the collapsed summary row's dense inline PV/EV/AV
// bar. The modal's own SPI/CPI figures use StatTile's valueColor instead.
function IndexValue({ value }: { value: number | null }) {
  if (value == null) return <span className="text-slate-300">—</span>;
  const band = INDEX_BAND_COLORS[indexBand(value)];
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-sm font-semibold"
      style={{ backgroundColor: band.bg, color: band.text }}
    >
      {value.toFixed(2)}
    </span>
  );
}

type SprintSortKey = "wbsNumber" | "storyPoints" | "pctComplete" | "actualHours";

// Same clickable-column-header pattern as the Tasks tab's SortHeader
// (delivery-tasks-table.tsx) — kept as its own copy since that one isn't
// exported and the sort keys differ (this table has no "done"/"remaining").
function SortHeader({
  label,
  sortKey,
  active,
  dir,
  onClick,
  className,
}: {
  label: string;
  sortKey: SprintSortKey;
  active: boolean;
  dir: "asc" | "desc";
  onClick: (k: SprintSortKey) => void;
  className?: string;
}) {
  return (
    <th className={className}>
      <button
        type="button"
        onClick={() => onClick(sortKey)}
        className={clsx("inline-flex items-center gap-1 hover:text-slate-700", active && "text-slate-800")}
      >
        {label}
        <IconSort className={clsx("h-3 w-3 shrink-0", active ? "text-slate-600" : "text-slate-300", active && dir === "desc" && "rotate-180")} />
      </button>
    </th>
  );
}

// Every row in this table is, by definition, committed to a sprint — so
// unlike the Tasks tab's derivation there's no "Not Started" state here:
// commitment alone already means work is underway.
function StatusPill({ pctComplete }: { pctComplete: number }) {
  const status = STATUS_COLORS[pctComplete >= 1 ? "COMPLETED" : "IN_PROGRESS"];
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap"
      style={{ backgroundColor: status.bg, color: status.text }}
    >
      {status.label}
    </span>
  );
}

function PersonAvatar({ name }: { name: string | null }) {
  return (
    <span
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
      style={{ backgroundColor: avatarColorFromString(name ?? "?") }}
    >
      {initials(name ?? "?")}
    </span>
  );
}

// A task committed to an OPEN sprint — tracked directly (no weekly rows),
// editable inline below. actualHours here is already sprint-scoped (see
// sprintOwnHours in lib/calculations.ts), not the task's lifetime total —
// sprintEntryHours is carried alongside purely so an edit can be
// translated back to the absolute value actually stored on WbsTask.
export type SprintTaskDrillDown = {
  id: string;
  wbsNumber: string;
  title: string;
  storyPoints: number;
  pctComplete: number;
  actualHours: number;
  sprintEntryHours: number;
  personId: string | null;
  personName: string | null;
};

// A task detached from this (still-open) sprint mid-flight — moved to
// another sprint, or uncommitted back to the backlog — while this one was
// still open. Frozen at the moment it left (see assignTaskToSprint), shown
// read-only below the live rows so the sprint visibly still accounts for
// it instead of just silently recomputing over what's left.
export type DepartedTaskEntry = {
  taskId: string;
  wbsNumber: string;
  title: string;
  storyPoints: number;
  pctComplete: number;
  sprintOwnHours: number;
};

// One row of a CLOSED sprint's frozenTaskSnapshot — permanent record of
// which tasks earned the frozen PV/EV/AV, immune to later edits on the
// (mutable) WbsTask rows themselves.
export type FrozenTaskSnapshotEntry = {
  taskId: string;
  wbsNumber: string;
  title: string;
  storyPoints: number;
  pctComplete: number;
  /** In snapshots taken since hours were frozen with each task (all current ones). */
  sprintOwnHours?: number;
};

// A backlog task not yet committed to any sprint — offered by the "import
// from backlog" picker below. Tasks are still defined on the Tasks tab;
// this only commits an existing one.
export type BacklogTaskOption = {
  id: string;
  wbsNumber: string;
  title: string;
  storyPoints: number;
};

export type SprintAllocationData = {
  id: string;
  personId: string;
  personName: string;
  competencyLevel: string | null;
  allocationPct: number;
  jiraHours: number | null;
};

export type SprintSummaryData = {
  id: string;
  name: string;
  goal: string | null;
  startDate: Date;
  endDate: Date;
  closedAt: Date | null;
  startedAt: Date | null;
  pv: number;
  ev: number;
  av: number;
  tasks: SprintTaskDrillDown[]; // live — only used while open
  departedTasks: DepartedTaskEntry[]; // tasks that left while open — see assignTaskToSprint; empty once closed (folded into frozenTasks)
  frozenTasks: FrozenTaskSnapshotEntry[]; // from frozenTaskSnapshot — only used once closed
  allocations: SprintAllocationData[];
};

function AssigneeSelect({ taskId, projectId, value, roster }: { taskId: string; projectId: string; value: string; roster: RosterPerson[] }) {
  const [selected, setSelected] = useFieldDraft(value);
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="min-w-[120px]">
      <select
        className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-400 disabled:opacity-50"
        value={selected}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          const prev = selected;
          setSelected(next);
          setError(null);
          startTransition(async () => {
            try {
              await updateTaskProgress(taskId, projectId, { personId: next || null });
            } catch (err) {
              setError(errorText(err, "Failed to set assignee."));
              setSelected(prev);
            }
          });
        }}
      >
        <option value="">— Unassigned —</option>
        {roster.map((p) => (
          <option key={p.personId} value={p.personId}>
            {p.personName}
          </option>
        ))}
      </select>
      {error && <p className="text-xs text-risk-600 mt-0.5">{error}</p>}
    </div>
  );
}

/**
 * Reference-only capacity cross-check ("did they really spend the hours we
 * assumed") — Jira Hours is manually typed in by the PM (no live Jira API),
 * and neither field here ever feeds PV/EV/AV.
 */
function TeamAllocationPanel({
  projectId,
  sprintId,
  allocations,
  roster,
  closed,
  canWrite,
}: {
  projectId: string;
  sprintId: string;
  allocations: SprintAllocationData[];
  roster: RosterPerson[];
  closed: boolean;
  canWrite: boolean;
}) {
  const [selected, setSelected] = useState("");
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);

  const available = roster.filter((p) => !allocations.some((a) => a.personId === p.personId));
  const editable = canWrite && !closed;

  if (allocations.length === 0 && !editable) return null;

  return (
    <div className="mb-7">
      <SectionHeader
        icon={<IconUsers />}
        iconWrapClass="bg-brand-50 text-brand-600"
        title={
          <>
            Team Allocation <span className="font-normal text-slate-400">(reference only — not part of PV/EV/AV)</span>
          </>
        }
        className="mb-2"
      />
      <div className="rounded-xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <th className="py-2.5 px-3">Person</th>
              <th className="py-2.5 px-3 w-36">Allocation %</th>
              <th className="py-2.5 px-3 w-32">Jira Hours</th>
              {editable && <th className="py-2.5 px-3 w-8" />}
            </tr>
          </thead>
          <tbody>
            {allocations.map((a) => (
              <tr key={a.id} className="border-t border-slate-100">
                <td className="py-2 px-3">
                  <div className="flex items-center gap-2">
                    <PersonAvatar name={a.personName} />
                    <span className="text-slate-600">
                      {a.personName}
                      {a.competencyLevel ? ` — ${a.competencyLevel}` : ""}
                    </span>
                  </div>
                </td>
                <td className="py-2 px-3 min-w-[100px]">
                  {editable ? (
                    <InlinePercent value={a.allocationPct} onSave={(v) => updateSprintAllocation(a.id, projectId, { allocationPct: v })} />
                  ) : (
                    <span className="text-slate-600">{Math.round(a.allocationPct * 100)}%</span>
                  )}
                </td>
                <td className="py-2 px-3 min-w-[90px]">
                  {editable ? (
                    <InlineNumber value={a.jiraHours} step={0.5} onSave={(v) => updateSprintAllocation(a.id, projectId, { jiraHours: v })} />
                  ) : (
                    <span className="text-slate-600">{a.jiraHours ?? "—"}</span>
                  )}
                </td>
                {editable && (
                  <td className="py-2 px-3">
                    <RowActionsMenu
                      actions={[
                        {
                          label: "Remove from allocation",
                          pendingLabel: "Removing...",
                          danger: true,
                          onClick: () => deleteSprintAllocation(a.id, projectId),
                        },
                      ]}
                    />
                  </td>
                )}
              </tr>
            ))}
            {allocations.length === 0 && (
              <tr>
                <td colSpan={editable ? 4 : 3} className="py-3 px-3 text-slate-400">
                  No one allocated to this sprint yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {editable && available.length > 0 && (
        <div className="mt-3 flex items-center gap-2">
          <select
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-400"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            disabled={pending}
          >
            <option value="">Add person…</option>
            {available.map((p) => (
              <option key={p.personId} value={p.personId}>
                {p.personName}
              </option>
            ))}
          </select>
          <button
            onClick={() =>
              startTransition(async () => {
                setError(null);
                try {
                  await addSprintAllocation(sprintId, selected, projectId);
                  setSelected("");
                } catch (err) {
                  setError(errorText(err, "Failed to add person."));
                }
              })
            }
            disabled={pending || !selected}
            className="rounded-md bg-brand-600 text-white text-sm font-medium px-3.5 py-1.5 hover:bg-brand-700 disabled:opacity-50"
          >
            + Add
          </button>
          {error && <span className="text-xs text-risk-600">{error}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * PV/EV/AV are passed in pre-computed: for an open sprint the caller
 * derives them live (0/100 rule, see sprintEarnedValue), for a closed one
 * they're the permanent frozen* snapshot from the Sprint row — this
 * component never needs to know or care which. Same split for the
 * drill-down: open sprints show `tasks` (live, editable inline); closed
 * sprints show `frozenTasks` (read-only, from frozenTaskSnapshot) so the
 * "which tasks earned this" list can never drift from the frozen totals.
 */
export function SprintSummaryRow({
  projectId,
  sprint,
  roster,
  backlogTasks,
  allProjectTasks,
  otherOpenSprints,
  canWrite,
  isAdmin,
  canRenameAny,
  ai = false,
}: {
  projectId: string;
  sprint: SprintSummaryData;
  roster: RosterPerson[];
  backlogTasks: BacklogTaskOption[];
  allProjectTasks: { id: string; wbsNumber: string; title: string }[];
  otherOpenSprints: { id: string; name: string }[];
  canWrite: boolean;
  isAdmin: boolean;
  /** Super Admin or Admin (TPM): may rename this sprint even when closed or read-only otherwise. */
  canRenameAny: boolean;
  /** Show the AI helpers, "Suggest a goal" and "Explain these numbers" (the project's PM or Super Admin, with the AI assistant on). */
  ai?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // Same duplicate-title detection as the Tasks tab, against every task in
  // the project (not just this sprint's own) — a title edited here can
  // collide with a task sitting in the backlog or another sprint just as
  // easily as one in the Tasks tab.
  const duplicateWbsByTaskId = useMemo(() => computeDuplicateRefs(allProjectTasks), [allProjectTasks]);
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);
  const [startPending, startStartTransition] = useActionTransition();
  const [startError, setStartError] = useState<string | null>(null);
  const [deletePending, startDeleteTransition] = useActionTransition();
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reopenPending, startReopenTransition] = useActionTransition();
  const [reopenError, setReopenError] = useState<string | null>(null);
  const [selectedBacklogId, setSelectedBacklogId] = useState("");
  const [importPending, startImportTransition] = useActionTransition();
  const [importError, setImportError] = useState<string | null>(null);
  const [triageOpen, setTriageOpen] = useState(false);
  const [triageChoices, setTriageChoices] = useState<Record<string, string>>({});
  const [triagePending, startTriageTransition] = useActionTransition();
  const [triageError, setTriageError] = useState<string | null>(null);

  // Task table filters — status/%complete apply to any task row (open or
  // closed, since even a frozen snapshot carries pctComplete); the hours
  // range only applies to the open/live table, since a closed sprint's
  // frozenTaskSnapshot never captured actualHours in the first place.
  const [statusFilter, setStatusFilter] = useState<"ALL" | "IN_PROGRESS" | "COMPLETED">("ALL");
  const [pctMin, setPctMin] = useState("");
  const [pctMax, setPctMax] = useState("");
  const [hoursMin, setHoursMin] = useState("");
  const [hoursMax, setHoursMax] = useState("");
  const filtersActive = statusFilter !== "ALL" || pctMin !== "" || pctMax !== "" || hoursMin !== "" || hoursMax !== "";
  function clearFilters() {
    setStatusFilter("ALL");
    setPctMin("");
    setPctMax("");
    setHoursMin("");
    setHoursMax("");
  }
  function matchesFilters(pctComplete: number, actualHours: number | null) {
    if (statusFilter === "IN_PROGRESS" && pctComplete >= 1) return false;
    if (statusFilter === "COMPLETED" && pctComplete < 1) return false;
    const pct = pctComplete * 100;
    if (pctMin !== "" && pct < Number(pctMin)) return false;
    if (pctMax !== "" && pct > Number(pctMax)) return false;
    if (actualHours != null) {
      if (hoursMin !== "" && actualHours < Number(hoursMin)) return false;
      if (hoursMax !== "" && actualHours > Number(hoursMax)) return false;
    }
    return true;
  }

  const [sort, setSort] = useState<{ key: SprintSortKey; dir: "asc" | "desc" } | null>(null);
  const toggleSort = (key: SprintSortKey) => {
    setSort((prev) => (prev?.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "asc" }));
  };
  // Shared by all three row groups below (live/departed/frozen) — takes a
  // getter for "actual hours" since that field is named differently (or
  // absent) on each of the three row shapes.
  function sortTasks<T extends { wbsNumber: string; storyPoints: number; pctComplete: number }>(list: T[], hoursOf: (t: T) => number): T[] {
    if (!sort) return list;
    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sort.key === "wbsNumber") cmp = compareWbsNumbers(a.wbsNumber, b.wbsNumber);
      else if (sort.key === "storyPoints") cmp = a.storyPoints - b.storyPoints;
      else if (sort.key === "pctComplete") cmp = a.pctComplete - b.pctComplete;
      else cmp = hoursOf(a) - hoursOf(b);
      return sort.dir === "asc" ? cmp : -cmp;
    });
  }

  const cpi = competencyCpi(sprint.ev, sprint.av);
  const spi = sprint.pv ? sprint.ev / sprint.pv : null;
  const closed = !!sprint.closedAt;
  const started = !!sprint.startedAt;
  const draft = !closed && !started;
  const editable = canWrite && !closed;
  const taskColCount = closed ? 5 : editable ? 8 : 7;
  // Only live, still-committed tasks need a decision — a task that's
  // already departed this (still-open) sprint is handled by its own
  // destination, and won't reappear here.
  const incompleteTasks = sprint.tasks.filter((t) => t.pctComplete < 1);
  // Grand-total row always reflects the whole sprint regardless of the
  // filters above — filters narrow what's *displayed*, not what's *counted*.
  // Mirrors "still counted in its totals" for departed tasks (see below).
  const totalActualHours =
    sprint.tasks.reduce((sum, t) => sum + t.actualHours, 0) + sprint.departedTasks.reduce((sum, t) => sum + t.sprintOwnHours, 0);
  const visibleFrozenTasks = sortTasks(
    sprint.frozenTasks.filter((t) => matchesFilters(t.pctComplete, null)),
    () => 0
  );
  const visibleTasks = sortTasks(
    sprint.tasks.filter((t) => matchesFilters(t.pctComplete, t.actualHours)),
    (t) => t.actualHours
  );
  const visibleDepartedTasks = sortTasks(
    sprint.departedTasks.filter((t) => matchesFilters(t.pctComplete, t.sprintOwnHours)),
    (t) => t.sprintOwnHours
  );

  async function handleStartSprint() {
    // Ask first: the transition's pending state is for the save, not the question.
    if (!(await confirmAction(`Start "${sprint.name}"? PV/EV/AV tracking begins now.`))) return;
    startStartTransition(async () => {
      setStartError(null);
      try {
        await startSprint(sprint.id, projectId);
      } catch (err) {
        setStartError(errorText(err, "Failed to start sprint."));
      }
    });
  }

  async function startClose() {
    if (incompleteTasks.length === 0) {
      if (!(await confirmAction(`Close "${sprint.name}"? This freezes its PV/EV/AV permanently and can't be undone.`))) return;
      startTransition(async () => {
        setError(null);
        try {
          await closeSprint(sprint.id, projectId);
        } catch (err) {
          setError(errorText(err, "Failed to close sprint."));
        }
      });
      return;
    }
    setError(null);
    setTriageError(null);
    setTriageChoices({});
    setTriageOpen(true);
  }

  async function confirmTriageAndClose() {
    if (!(await confirmAction(`Close "${sprint.name}"? This freezes its PV/EV/AV permanently and can't be undone.`))) return;
    startTriageTransition(async () => {
      setTriageError(null);
      const moves = Object.entries(triageChoices)
        .filter(([, targetSprintId]) => targetSprintId)
        .map(([taskId, targetSprintId]) => ({ taskId, targetSprintId }));
      try {
        await closeSprintWithMoves(sprint.id, projectId, moves);
        setTriageOpen(false);
      } catch (err) {
        setTriageError(errorText(err, "Failed to close sprint."));
      }
    });
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white hover:border-slate-300 transition-colors">
      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setOpen(true)}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 cursor-pointer hover:bg-slate-50/60"
      >
        <div className="flex items-center gap-3">
          <span className={`h-2 w-2 rounded-full ${closed ? "bg-slate-400" : draft ? "bg-warn-400" : "bg-good-500"}`} />
          <span className="text-sm font-semibold text-slate-800">{sprint.name}</span>
          <span className="text-xs text-slate-400">
            {formatDate(sprint.startDate)} – {formatDate(sprint.endDate)}
          </span>
          {closed ? (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Closed</span>
          ) : draft ? (
            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-600">Draft</span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-good-50 px-2 py-0.5 text-xs font-semibold text-good-700">Open</span>
          )}
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-500">
          <span>PV {sprint.pv.toFixed(1)}</span>
          <span>EV {sprint.ev.toFixed(1)}</span>
          <span>AV {sprint.av.toFixed(1)}</span>
          <span className="flex items-center gap-1">
            SPI <IndexValue value={spi} />
          </span>
          <span className="flex items-center gap-1" title="Effort Index: earned points ÷ competency-adjusted man-days (estimate accuracy)">
            Effort <IndexValue value={cpi} />
          </span>
          <span className="text-slate-400">›</span>
        </div>
      </div>
      {open && (
        <div className={DIALOG_BACKDROP}>
          <div className="m-auto bg-white rounded-2xl shadow-xl max-w-6xl w-full max-h-[88vh] overflow-y-auto p-6">
            <div className="flex items-start justify-between gap-4 mb-5">
              {/* Takes the row's width, so the goal box isn't squeezed to its minimum. */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2.5">
                  <span className={`h-2.5 w-2.5 rounded-full ${closed ? "bg-slate-400" : draft ? "bg-warn-400" : "bg-good-500"}`} />
                  <h3 className="text-xl font-bold text-slate-900">{sprint.name}</h3>
                  {closed ? (
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Closed</span>
                  ) : draft ? (
                    <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-600">Draft</span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-good-50 px-2 py-0.5 text-xs font-semibold text-good-700">Open</span>
                  )}
                </div>
                <p className="text-sm text-slate-500 mt-1">
                  {formatDate(sprint.startDate)} – {formatDate(sprint.endDate)}
                </p>
                <div className="mt-2 flex items-start gap-2 text-sm">
                  <span className="mt-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Goal</span>
                  {canWrite ? (
                    <div className="min-w-[280px] max-w-2xl flex-1">
                      {/* Keyed on the saved goal so a picked AI suggestion shows up here. */}
                      <InlineText
                        key={sprint.goal ?? ""}
                        value={sprint.goal ?? ""}
                        placeholder="What this sprint sets out to do (leads the sprint report)"
                        onSave={(v) => setSprintGoal(sprint.id, projectId, v)}
                      />
                      {ai && !closed && (
                        <SprintGoalDraft sprintName={sprint.name} titles={sprint.tasks.map((t) => t.title)} onUse={(g) => setSprintGoal(sprint.id, projectId, g)} />
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-700">{sprint.goal ?? "Not set"}</span>
                  )}
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                className="rounded-full p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 text-xl leading-none"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-7">
              <StatTile icon={<IconTarget />} iconWrapClass="bg-brand-50 text-brand-600" label="PV" value={sprint.pv.toFixed(1)} />
              <StatTile icon={<IconCheckCircle />} iconWrapClass="bg-good-50 text-good-600" label="EV" value={sprint.ev.toFixed(1)} />
              <StatTile icon={<IconClock />} iconWrapClass="bg-warn-50 text-warn-600" label="AV" value={sprint.av.toFixed(1)} />
              <StatTile
                icon={<IconChart />}
                iconWrapClass="bg-slate-100 text-slate-600"
                label="SPI"
                value={spi == null ? "—" : spi.toFixed(2)}
                valueColor={spi == null ? undefined : INDEX_BAND_COLORS[indexBand(spi)].text}
              />
              <StatTile
                icon={<IconChart />}
                iconWrapClass="bg-brand-50 text-brand-600"
                label="Effort Index"
                value={cpi == null ? "—" : cpi.toFixed(2)}
                valueColor={cpi == null ? undefined : INDEX_BAND_COLORS[indexBand(cpi)].text}
              />
            </div>

            {ai && !draft && (
              <SprintCpiExplain
                input={{
                  sprintName: sprint.name,
                  closed,
                  pv: sprint.pv,
                  ev: sprint.ev,
                  av: sprint.av,
                  tasks: closed
                    ? sprint.frozenTasks.map((t) => ({ ...t, hours: t.sprintOwnHours ?? null }))
                    : [
                        ...sprint.tasks.map((t) => ({ ...t, hours: t.actualHours })),
                        ...sprint.departedTasks.map((t) => ({ ...t, hours: t.sprintOwnHours })),
                      ],
                }}
              />
            )}

            <div className="mb-7">
              <SectionHeader icon={<IconClipboardList />} iconWrapClass="bg-brand-50 text-brand-600" title="Tasks" className="mb-2" />
              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                    className="rounded border border-slate-200 px-1.5 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-slate-400"
                  >
                    <option value="ALL">All statuses</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                  <div className="flex items-center gap-1 rounded border border-slate-200 px-1.5 py-1 text-xs text-slate-500">
                    <span className="text-slate-400">%</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      placeholder="Min"
                      value={pctMin}
                      onChange={(e) => setPctMin(e.target.value)}
                      className="w-10 focus:outline-none"
                    />
                    <span className="text-slate-300">–</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      placeholder="Max"
                      value={pctMax}
                      onChange={(e) => setPctMax(e.target.value)}
                      className="w-10 focus:outline-none"
                    />
                  </div>
                  {!closed && (
                    <div className="flex items-center gap-1 rounded border border-slate-200 px-1.5 py-1 text-xs text-slate-500">
                      <span className="text-slate-400">Hrs</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="Min"
                        value={hoursMin}
                        onChange={(e) => setHoursMin(e.target.value)}
                        className="w-10 focus:outline-none"
                      />
                      <span className="text-slate-300">–</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="Max"
                        value={hoursMax}
                        onChange={(e) => setHoursMax(e.target.value)}
                        className="w-10 focus:outline-none"
                      />
                    </div>
                  )}
                  {filtersActive && (
                    <button onClick={clearFilters} className="text-xs text-slate-400 hover:text-slate-700">
                      Clear filters
                    </button>
                  )}
                  <div className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-500">
                    Total Actual Hrs <span className="font-semibold text-slate-800">{totalActualHours}</span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <tr className="text-left text-xs font-semibold text-slate-500 uppercase tracking-wide">
                        <SortHeader label="WBS#" sortKey="wbsNumber" active={sort?.key === "wbsNumber"} dir={sort?.dir ?? "asc"} onClick={toggleSort} className="py-2.5 px-3 w-32" />
                        <th className="py-2.5 px-3">Title</th>
                        <SortHeader label="Story Pts" sortKey="storyPoints" active={sort?.key === "storyPoints"} dir={sort?.dir ?? "asc"} onClick={toggleSort} className="py-2.5 px-3 w-28" />
                        <SortHeader label="% Complete" sortKey="pctComplete" active={sort?.key === "pctComplete"} dir={sort?.dir ?? "asc"} onClick={toggleSort} className="py-2.5 px-3 w-28" />
                        {!closed && (
                          <SortHeader label="Actual Hrs" sortKey="actualHours" active={sort?.key === "actualHours"} dir={sort?.dir ?? "asc"} onClick={toggleSort} className="py-2.5 px-3 w-32" />
                        )}
                        {!closed && <th className="py-2.5 px-3 w-36">Assignee</th>}
                        <th className="py-2.5 px-3 w-28">Status</th>
                        {editable && <th className="py-2.5 px-3 w-10" />}
                      </tr>
                    </thead>
                    <tbody>
                      {closed
                        ? visibleFrozenTasks.map((t) => (
                            <tr key={t.taskId} className="border-t border-slate-100">
                              <td className="py-2 px-3 text-slate-600">{t.wbsNumber || "—"}</td>
                              <td className="py-2 px-3 text-slate-600">{t.title}</td>
                              <td className="py-2 px-3 text-slate-500">{t.storyPoints}</td>
                              <td className="py-2 px-3 text-slate-500">{Math.round(t.pctComplete * 100)}%</td>
                              <td className="py-2 px-3">
                                <StatusPill pctComplete={t.pctComplete} />
                              </td>
                            </tr>
                          ))
                        : visibleTasks.map((t) => (
                            <tr key={t.id} className="border-t border-slate-100">
                              <td className="py-2 px-3">
                                {editable ? (
                                  <InlineText value={t.wbsNumber} onSave={(v) => updateWbsTask(t.id, projectId, { wbsNumber: v })} />
                                ) : (
                                  <span className="text-slate-600">{t.wbsNumber || "—"}</span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-1.5">
                                  <div className="min-w-0 flex-1">
                                    {editable ? (
                                      <InlineText value={t.title} onSave={(v) => updateWbsTask(t.id, projectId, { title: v })} />
                                    ) : (
                                      <span className="text-slate-600">{t.title}</span>
                                    )}
                                  </div>
                                  {duplicateWbsByTaskId.has(t.id) && (
                                    <DuplicateBadge
                                      projectId={projectId}
                                      taskId={t.id}
                                      otherRefs={duplicateWbsByTaskId.get(t.id)!}
                                      canWrite={editable}
                                    />
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 min-w-[80px]">
                                {editable ? (
                                  <InlineNumber value={t.storyPoints} step={0.125} onSave={(v) => updateWbsTask(t.id, projectId, { storyPoints: v ?? 0 })} />
                                ) : (
                                  <span className="text-slate-500">{t.storyPoints}</span>
                                )}
                              </td>
                              <td className="py-2 px-3 min-w-[100px]">
                                {editable ? (
                                  <InlinePercent value={t.pctComplete} onSave={(v) => updateTaskProgress(t.id, projectId, { pctComplete: v })} />
                                ) : (
                                  <span className="text-slate-600">{Math.round(t.pctComplete * 100)}%</span>
                                )}
                              </td>
                              <td className="py-2 px-3 min-w-[90px]">
                                {editable ? (
                                  <InlineNumber
                                    value={t.actualHours}
                                    step={0.5}
                                    onSave={(v) => updateTaskProgress(t.id, projectId, { actualHours: t.sprintEntryHours + (v ?? 0) })}
                                  />
                                ) : (
                                  <span className="text-slate-600">{t.actualHours}</span>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <div className="flex items-center gap-2">
                                  <PersonAvatar name={t.personName} />
                                  {editable ? (
                                    <AssigneeSelect taskId={t.id} projectId={projectId} value={t.personId ?? ""} roster={roster} />
                                  ) : (
                                    <span className="text-slate-600">{t.personName ?? "—"}</span>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3">
                                <StatusPill pctComplete={t.pctComplete} />
                              </td>
                              {editable && (
                                <td className="py-2 px-3">
                                  <RowActionsMenu
                                    actions={[
                                      {
                                        label: "Remove from sprint",
                                        pendingLabel: "Removing...",
                                        danger: true,
                                        onClick: () => assignTaskToSprint(t.id, null, projectId),
                                      },
                                    ]}
                                  />
                                </td>
                              )}
                            </tr>
                          ))}
                      {!closed &&
                        visibleDepartedTasks.map((t) => (
                          <tr key={`departed-${t.taskId}`} className="border-t border-slate-100 bg-slate-50/50 text-slate-400" title="Moved to another sprint (or back to the backlog) while this sprint was open — still counted in its totals">
                            <td className="py-2 px-3">{t.wbsNumber || "—"}</td>
                            <td className="py-2 px-3">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate">{t.title}</span>
                                <span className="inline-flex shrink-0 items-center rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-500">
                                  Moved
                                </span>
                              </div>
                            </td>
                            <td className="py-2 px-3">{t.storyPoints}</td>
                            <td className="py-2 px-3">{Math.round(t.pctComplete * 100)}%</td>
                            <td className="py-2 px-3">{t.sprintOwnHours}</td>
                            <td className="py-2 px-3">—</td>
                            <td className="py-2 px-3">
                              <StatusPill pctComplete={t.pctComplete} />
                            </td>
                            {editable && <td className="py-2 px-3" />}
                          </tr>
                        ))}
                      {(closed ? sprint.frozenTasks.length : sprint.tasks.length + sprint.departedTasks.length) === 0 && (
                        <tr>
                          <td colSpan={taskColCount} className="py-3 px-3 text-slate-400">
                            No tasks committed to this sprint {closed ? "when it closed" : "yet — add one below"}.
                          </td>
                        </tr>
                      )}
                      {filtersActive &&
                        (closed ? sprint.frozenTasks.length : sprint.tasks.length + sprint.departedTasks.length) > 0 &&
                        visibleFrozenTasks.length + visibleTasks.length + visibleDepartedTasks.length === 0 && (
                          <tr>
                            <td colSpan={taskColCount} className="py-3 px-3 text-slate-400">
                              No tasks match these filters.{" "}
                              <button onClick={clearFilters} className="font-medium text-brand-600 hover:text-brand-700">
                                Clear filters
                              </button>
                            </td>
                          </tr>
                        )}
                      <tr className="border-t border-slate-200 font-medium text-slate-700">
                        <td className="py-2 px-3" colSpan={taskColCount - 1}>
                          Grand Total (Earned Value)
                        </td>
                        <td className="py-2 px-3">{sprint.ev.toFixed(1)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              {editable && (
                <div className="mt-3">
                  {backlogTasks.length > 0 ? (
                    <div className="flex items-center gap-2">
                      <select
                        className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm hover:border-slate-300 focus:outline-none focus:ring-1 focus:ring-slate-400"
                        value={selectedBacklogId}
                        onChange={(e) => setSelectedBacklogId(e.target.value)}
                        disabled={importPending}
                      >
                        <option value="">Import from backlog…</option>
                        {backlogTasks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {duplicateWbsByTaskId.has(t.id) ? "⚠ " : ""}
                            {t.wbsNumber ? `${t.wbsNumber} — ` : ""}
                            {t.title} ({t.storyPoints} pts)
                            {duplicateWbsByTaskId.has(t.id) ? ` — dup of WBS ${duplicateWbsByTaskId.get(t.id)!.join(", ")}` : ""}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() =>
                          startImportTransition(async () => {
                            setImportError(null);
                            try {
                              await assignTaskToSprint(selectedBacklogId, sprint.id, projectId);
                              setSelectedBacklogId("");
                            } catch (err) {
                              setImportError(errorText(err, "Failed to add task to sprint."));
                            }
                          })
                        }
                        disabled={importPending || !selectedBacklogId}
                        className="rounded-md bg-brand-600 text-white text-sm font-medium px-3.5 py-1.5 hover:bg-brand-700 disabled:opacity-50"
                      >
                        {importPending ? "Adding..." : "+ Add"}
                      </button>
                      {importError && <span className="text-xs text-risk-600">{importError}</span>}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">No unassigned backlog tasks — define a new one on the Tasks tab.</p>
                  )}
                </div>
              )}
            </div>

            <TeamAllocationPanel
              projectId={projectId}
              sprintId={sprint.id}
              allocations={sprint.allocations}
              roster={roster}
              closed={closed}
              canWrite={canWrite}
            />

            {editable && (
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <h4 className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-3">Sprint settings</h4>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">Name</label>
                    <InlineText value={sprint.name} onSave={(v) => renameSprint(sprint.id, projectId, v)} />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">Start</label>
                    <InlineDate
                      value={toDateInputValue(sprint.startDate)}
                      onSave={(v) => updateSprint(sprint.id, projectId, { startDate: v ?? undefined })}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-0.5">End</label>
                    <InlineDate
                      value={toDateInputValue(sprint.endDate)}
                      onSave={(v) => updateSprint(sprint.id, projectId, { endDate: v ?? undefined })}
                    />
                  </div>
                  <button
                    onClick={async () => {
                      if (!(await confirmAction(`Delete sprint "${sprint.name}"? This can't be undone, and the sprint must have no committed tasks.`))) return;
                      startDeleteTransition(async () => {
                        setDeleteError(null);
                        try {
                          await deleteSprint(sprint.id, projectId);
                        } catch (err) {
                          setDeleteError(errorText(err, "Failed to delete sprint."));
                        }
                      });
                    }}
                    disabled={deletePending}
                    className="rounded-md border border-risk-300 text-risk-700 text-sm font-medium px-3.5 py-1.5 hover:bg-risk-50 disabled:opacity-50"
                  >
                    {deletePending ? "Deleting..." : "Delete Sprint"}
                  </button>
                </div>
                {deleteError && <p className="mt-1.5 text-xs text-risk-600">{deleteError}</p>}

                {started ? (
                  triageOpen ? (
                  <div className="mt-4 pt-4 border-t border-slate-200">
                    <div className="rounded-lg border border-warn-200 bg-warn-50/60 p-3.5 space-y-3">
                      <div>
                        <p className="text-sm font-medium text-slate-800">
                          {incompleteTasks.length} task{incompleteTasks.length === 1 ? "" : "s"} not done — decide before closing
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Move each into an already-open sprint now, or leave it here as spillover and close anyway.
                        </p>
                      </div>
                      <div className="space-y-2">
                        {incompleteTasks.map((t) => (
                          <div key={t.id} className="flex items-center justify-between gap-3 rounded-md bg-white border border-slate-200 px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-sm text-slate-700 truncate">
                                {t.wbsNumber ? `${t.wbsNumber} — ` : ""}
                                {t.title}
                              </p>
                              <p className="text-xs text-slate-400">{Math.round(t.pctComplete * 100)}% done</p>
                            </div>
                            <select
                              className="rounded border border-slate-200 px-2 py-1.5 text-xs disabled:opacity-50"
                              value={triageChoices[t.id] ?? ""}
                              onChange={(e) => setTriageChoices((c) => ({ ...c, [t.id]: e.target.value }))}
                              disabled={triagePending}
                            >
                              <option value="">Leave as spillover</option>
                              {otherOpenSprints.map((s) => (
                                <option key={s.id} value={s.id}>
                                  Move to {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                      {otherOpenSprints.length === 0 && (
                        <p className="text-xs text-warn-700">
                          No other open sprint to move tasks into — create one first, or leave everything as spillover.
                        </p>
                      )}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          onClick={confirmTriageAndClose}
                          disabled={triagePending}
                          className="rounded-xl bg-brand-600 text-white text-sm font-medium px-4 py-2 hover:bg-brand-700 disabled:opacity-50"
                        >
                          {triagePending ? "Closing..." : "Confirm & Close"}
                        </button>
                        <button
                          onClick={() => setTriageOpen(false)}
                          disabled={triagePending}
                          className="rounded-md border border-slate-300 text-slate-700 text-sm font-medium px-4 py-2 hover:bg-slate-50 disabled:opacity-50 bg-white"
                        >
                          Cancel
                        </button>
                        {triageError && <span className="text-xs text-risk-600">{triageError}</span>}
                      </div>
                    </div>
                  </div>
                  ) : (
                    <div className="mt-4 pt-4 border-t border-slate-200 flex items-center gap-2">
                      <button
                        onClick={startClose}
                        disabled={pending}
                        className="rounded-xl border border-slate-300 text-slate-700 text-sm font-medium px-4 py-2 hover:bg-slate-50 disabled:opacity-50 bg-white"
                      >
                        {pending ? "Closing..." : "Close Sprint"}
                      </button>
                      {error && <span className="text-xs text-risk-600">{error}</span>}
                    </div>
                  )
                ) : (
                  <div className="mt-4 pt-4 border-t border-slate-200 flex items-center gap-2">
                    <button
                      onClick={handleStartSprint}
                      disabled={startPending}
                      className="rounded-xl border border-slate-300 text-slate-700 text-sm font-medium px-4 py-2 hover:bg-slate-50 disabled:opacity-50 bg-white"
                    >
                      {startPending ? "Starting..." : "Start Sprint"}
                    </button>
                    {startError && <span className="text-xs text-risk-600">{startError}</span>}
                  </div>
                )}
              </div>
            )}

            {canRenameAny && !editable && (
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <h4 className="text-xs font-semibold text-slate-600 uppercase tracking-wide mb-1">Admin — rename sprint</h4>
                <p className="text-xs text-slate-500 mb-3">
                  {closed
                    ? "Only the name can change — dates and the frozen PV/EV/AV stay as recorded."
                    : "Admins can rename any sprint; the rest of it is edited by the project's PM."}
                </p>
                <label className="block text-[11px] text-slate-500 mb-0.5">Name</label>
                <div className="max-w-xs">
                  <InlineText value={sprint.name} onSave={(v) => renameSprint(sprint.id, projectId, v)} />
                </div>
              </div>
            )}

            {closed && isAdmin && (
              <div className="mt-5 rounded-xl border border-warn-200 bg-warn-50/60 p-4">
                <h4 className="text-xs font-semibold text-warn-800 uppercase tracking-wide mb-2">Admin — sprint is closed</h4>
                <p className="text-xs text-warn-700 mb-3">
                  Its PV/EV/AV are frozen and locked from editing. Reopen it to make it editable again — the numbers will be
                  recalculated live until it&rsquo;s closed again.
                </p>
                <button
                  onClick={async () => {
                    if (!(await confirmAction(`Reopen "${sprint.name}"? Its frozen PV/EV/AV will go back to being computed live until it's closed again.`))) return;
                    startReopenTransition(async () => {
                      setReopenError(null);
                      try {
                        await reopenSprint(sprint.id, projectId);
                      } catch (err) {
                        setReopenError(errorText(err, "Failed to reopen sprint."));
                      }
                    });
                  }}
                  disabled={reopenPending}
                  className="rounded-md bg-warn-600 text-white text-sm font-medium px-4 py-2 hover:bg-warn-700 disabled:opacity-50"
                >
                  {reopenPending ? "Reopening..." : "Reopen Sprint"}
                </button>
                {reopenError && <p className="mt-1.5 text-xs text-risk-600">{reopenError}</p>}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
