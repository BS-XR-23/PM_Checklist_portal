import { prisma } from "@/lib/prisma";
import { requireModuleAccess, requireUser } from "@/lib/rbac";
import { compareWbsNumbers } from "@/lib/format";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { liveSprintContribution, parseSprintContributions, shownSprintContribution, sprintTotalsFromContributions, sprintOwnHours } from "@/lib/calculations";
import { StatTile } from "@/components/ui/stat-tile";
import { PageGuide } from "@/components/ui/page-guide";
import { IconLayers, IconClock, IconCheckCircle, IconClipboardList } from "@/components/layout/icons";
import { AddSprintModal } from "../add-sprint-modal";
import { SprintPlaybookModal } from "../sprint-playbook-modal";
import { SprintSummaryRow, type SprintSummaryData } from "../sprint-summary-row";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function DeliverySprintsPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const [access, user] = await Promise.all([
    requireModuleAccess(params.projectId, "DELIVERY", "READ_LIMITED"),
    requireUser(),
  ]);
  const canWrite = access === "WRITE";
  // Reopening a closed sprint is Super-Admin-only (requireSprintAdmin in
  // delivery-actions.ts). Renaming any sprint — running or closed — is open
  // to Super Admin and Admin (TPM); PMs rename only while it's open.
  const isAdmin = can(user, "sprints.reopen");
  const canRenameAny = can(user, "projects.oversee");
  const ai = canWrite && (await aiAssistantAllowed(user, params.projectId));

  const [sprints, engagements, backlog] = await Promise.all([
    prisma.sprint.findMany({
      where: { projectId: params.projectId },
      orderBy: { createdAt: "asc" },
      include: {
        tasks: { orderBy: { createdAt: "asc" }, include: { person: true } },
        allocations: { include: { person: { include: { competency: true } } }, orderBy: { createdAt: "asc" } },
      },
      relationLoadStrategy: "join",
    }),
    prisma.projectEngagement.findMany({
      where: { projectId: params.projectId, personId: { not: null } },
      include: { person: { include: { competency: true } } },
      orderBy: { person: { name: "asc" } },
    }),
    // Tasks not yet committed to any sprint — what the Sprint panel's
    // "import from backlog" picker offers. The Tasks tab stays the only
    // place a task is *defined*; committing it is what the Sprint panel does.
    prisma.wbsTask.findMany({
      where: { projectId: params.projectId, sprintId: null },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const backlogTasks = backlog.map((t) => ({ id: t.id, wbsNumber: t.wbsNumber, title: t.title, storyPoints: t.storyPoints }));

  // Every WbsTask in the project is either sitting in the backlog or
  // committed to one of these sprints — no extra query needed to get the
  // full list for duplicate-title detection inside the Sprint popup.
  const allProjectTasks = [...backlog, ...sprints.flatMap((s) => s.tasks)].map((t) => ({
    id: t.id,
    wbsNumber: t.wbsNumber,
    title: t.title,
  }));

  // For the close-triage panel: which other sprints a spillover task could
  // move into right now (self excluded per-row below).
  const openSprints = sprints.filter((s) => !s.closedAt).map((s) => ({ id: s.id, name: s.name }));

  // One entry per person on the staffing plan (someone can fill several roles; empty roles have no one).
  const roster = Array.from(new Map(engagements.flatMap((e) => (e.person ? [[e.person.id, e.person] as const] : []))).values()).map((p) => ({
    personId: p.id,
    personName: p.name,
    competencyLevel: p.competency?.level ?? null,
  }));

  // Open sprints: PV/EV/AV computed live from current WbsTask state (0/100
  // rule for EV — see sprintEarnedValue), unioned with departedTaskSnapshot
  // so a task moved elsewhere or uncommitted mid-flight doesn't silently
  // drop out of the totals it already earned here (see assignTaskToSprint).
  // Closed sprints read their permanent frozen* snapshot (including
  // frozenTaskSnapshot, the drill-down list) instead of recomputing — see
  // closeSprint in delivery-actions.ts for why.
  const sprintSummaries: SprintSummaryData[] = sprints.map((s) => {
    const departedEntries = parseSprintContributions(s.departedTaskSnapshot);
    const liveEntries = s.tasks.map(liveSprintContribution);
    const { plannedValue: pv, earnedValue: ev, actualValue: av } = s.closedAt
      ? { plannedValue: s.frozenPlannedPoints ?? 0, earnedValue: s.frozenEarnedPoints ?? 0, actualValue: s.frozenActualValue ?? 0 }
      : !s.startedAt
        ? { plannedValue: 0, earnedValue: 0, actualValue: 0 }
        : sprintTotalsFromContributions([...liveEntries, ...departedEntries]);

    // Same natural WBS# sort as the Tasks tab, not commit order — a PM
    // scanning a sprint's drill-down expects it grouped the same way.
    const tasks = [...s.tasks]
      .sort((a, b) => compareWbsNumbers(a.wbsNumber, b.wbsNumber))
      .map((t) => ({
        id: t.id,
        wbsNumber: t.wbsNumber,
        title: t.title,
        storyPoints: t.storyPoints,
        pctComplete: t.pctComplete,
        // Sprint-scoped, not the task's lifetime total (that's the Task
        // tab's job) — see sprintOwnHours in lib/calculations.ts. Paired
        // with sprintEntryHours so the row's edit can translate back to
        // the absolute value actually stored on WbsTask.
        actualHours: sprintOwnHours(t.actualHours, t.sprintEntryHours),
        sprintEntryHours: t.sprintEntryHours,
        personId: t.personId,
        personName: t.personName,
      }));

    // Tasks that left this (still-open) sprint mid-flight — shown as a
    // read-only tail below the live rows so a PM can see the sprint still
    // accounts for them, not just its live total. Closed sprints don't
    // need this separately: their departures are already folded into
    // frozenTaskSnapshot at close time.
    // Both lists go to the browser: shownSprintContribution keeps only what
    // the view shows (no competency multipliers or old man-day rates).
    const departedTasks =
      s.closedAt || !s.startedAt ? [] : departedEntries.map(shownSprintContribution).sort((a, b) => compareWbsNumbers(a.wbsNumber, b.wbsNumber));

    const frozenTasks = parseSprintContributions(s.frozenTaskSnapshot)
      .map(shownSprintContribution)
      .sort((a, b) => compareWbsNumbers(a.wbsNumber, b.wbsNumber));

    const allocations = s.allocations.map((a) => ({
      id: a.id,
      personId: a.personId,
      personName: a.person.name,
      competencyLevel: a.person.competency?.level ?? null,
      allocationPct: a.allocationPct,
      jiraHours: a.jiraHours,
    }));

    return {
      id: s.id,
      name: s.name,
      goal: s.goal,
      startDate: s.startDate,
      endDate: s.endDate,
      closedAt: s.closedAt,
      startedAt: s.startedAt,
      pv,
      ev,
      av,
      tasks,
      departedTasks,
      frozenTasks,
      allocations,
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">Delivery — Sprints</h2>
          <p className="text-sm text-slate-500">
            0/100 rule: a committed task earns its full story points only once it&apos;s fully done. Open a sprint to
            import tasks from the backlog, update % complete, actual hours (e.g. read off Jira), and assignee. Close
            a sprint to freeze its PV/EV/AV permanently once it ends. New tasks are defined on the Tasks tab.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <SprintPlaybookModal />
          <a
            href={`/api/projects/${params.projectId}/delivery/export`}
            className="rounded-xl border border-slate-300 text-slate-700 text-sm font-medium px-4 py-2 hover:bg-slate-50 bg-white"
          >
            Export .xlsx
          </a>
          {canWrite && <AddSprintModal projectId={params.projectId} suggestedName={`Sprint ${sprints.length + 1}`} />}
        </div>
      </div>

      <PageGuide
        id="delivery-sprints"
        title="How progress gets tracked here"
        points={[
          <><strong>0/100 rule:</strong> a task earns its story points only once % Complete reaches 100 — there&apos;s no partial credit for a task that&apos;s 60% done.</>,
          <><strong>Actual Hours</strong> shown here is scoped to this sprint (hours logged since the task joined it), not the task&apos;s lifetime total.</>,
          <>Closing a sprint freezes its PV/EV/AV permanently. If any committed task is still incomplete, you&apos;ll be asked to move it into another open sprint or accept it as spillover before the sprint closes.</>,
          <>Once closed, a sprint needs an Admin to reopen it — that&apos;s meant for fixing a mistake, not for routine spillover handling.</>,
        ]}
      />

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <StatTile icon={<IconLayers />} iconWrapClass="bg-brand-50 text-brand-600" label="Total Sprints" value={String(sprints.length)} />
        <StatTile
          icon={<IconClock />}
          iconWrapClass="bg-slate-50 text-slate-600"
          label="Draft Sprints"
          value={String(sprints.filter((s) => !s.startedAt && !s.closedAt).length)}
        />
        <StatTile
          icon={<IconClock />}
          iconWrapClass="bg-brand-50 text-brand-600"
          label="Open Sprints"
          value={String(sprints.filter((s) => !!s.startedAt && !s.closedAt).length)}
        />
        <StatTile
          icon={<IconCheckCircle />}
          iconWrapClass="bg-good-50 text-good-600"
          label="Closed Sprints"
          value={String(sprints.filter((s) => s.closedAt).length)}
        />
        <StatTile icon={<IconClipboardList />} iconWrapClass="bg-warn-50 text-warn-600" label="Backlog Tasks" value={String(backlogTasks.length)} />
      </div>

      <div className="space-y-3">
        {sprintSummaries.length > 0 ? (
          sprintSummaries.map((s) => (
            <SprintSummaryRow
              key={s.id}
              projectId={params.projectId}
              sprint={s}
              roster={roster}
              backlogTasks={backlogTasks}
              allProjectTasks={allProjectTasks}
              otherOpenSprints={openSprints.filter((o) => o.id !== s.id)}
              canWrite={canWrite}
              isAdmin={isAdmin}
              canRenameAny={canRenameAny}
              ai={ai}
            />
          ))
        ) : (
          <p className="text-sm text-slate-400 rounded-xl border border-slate-200 bg-white p-4">
            No sprints yet — create one and commit tasks to it on the Tasks tab.
          </p>
        )}
      </div>
    </div>
  );
}
