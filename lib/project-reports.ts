import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { notify, projectPmUserIds } from "@/lib/notify";
import { DEFAULT_TIME_ZONE, localParts } from "@/lib/jobs/clock";
import { liveSprintContribution, parseSprintContributions, sprintTotalsFor, toSprintsForTotals, type SprintTaskContribution } from "@/lib/calculations";
import { buildSprintReportDocx, splitSprintTasks, sprintReportFileName, sprintSummary, type ReportTask, type SprintReportData } from "@/lib/sprint-report";
import { buildUatReportDocx, uatReportFileName, type UatReportData } from "@/lib/uat-report";
import { buildCpiReportXlsx, cpiReportFileName, workingDaysBetween, type CpiReportData } from "@/lib/cpi-report";
import { UserError } from "@/lib/user-error";
import { can, type AccessSubject } from "@/lib/access-core";

// The sprint, UAT and CPI reports (next-release plan, step D). Each report
// stores the data it was made from (ProjectReport.data), so its history
// never changes as the project moves on; the file is built on download,
// which lets a Super Admin's copy of the CPI report carry the competency
// multipliers that nobody else may see.

export type ProjectReportKind = "SPRINT" | "UAT" | "CPI";
export const REPORT_KINDS: ProjectReportKind[] = ["SPRINT", "UAT", "CPI"];

const AUTOMATIC = "PM Portal (automatic)";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** Today in the team's time zone, as midnight UTC (fmtReportDate reads dates in UTC). */
function today(): string {
  return `${localParts(new Date(), process.env.APP_TIME_ZONE || DEFAULT_TIME_ZONE).date}T00:00:00.000Z`;
}

const byWbs = <T extends { wbsNumber: string }>(a: T, b: T) => a.wbsNumber.localeCompare(b.wbsNumber, undefined, { numeric: true });

// --- Sprint report ---

export type SprintReportInput = { pmNote?: string | null; feedback?: string | null; meetingLink?: string | null };

const clean = (s: string | null | undefined, max: number) => {
  const t = (s ?? "").trim();
  return t ? t.slice(0, max) : null;
};

export async function buildSprintReportData(projectId: string, sprintId: string, input: SprintReportInput, actor: CurrentUser): Promise<SprintReportData> {
  const sprint = await prisma.sprint.findFirst({
    where: { id: sprintId, projectId },
    include: { project: { select: { name: true } }, tasks: { include: { milestone: { select: { name: true } } } } },
  });
  if (!sprint) throw new UserError("That sprint isn't on this project.");

  const planOnly = !sprint.startedAt;
  const closed = !!sprint.closedAt;
  const entries: SprintTaskContribution[] = closed
    ? parseSprintContributions(sprint.frozenTaskSnapshot)
    : [...sprint.tasks.map(liveSprintContribution), ...parseSprintContributions(sprint.departedTaskSnapshot)];

  // Where each task is now, for "moved to" and its milestone.
  const taskIds = entries.map((e) => e.taskId).filter(Boolean);
  const now = await prisma.wbsTask.findMany({
    where: { id: { in: taskIds }, projectId },
    select: { id: true, sprintId: true, sprint: { select: { name: true } }, milestone: { select: { name: true } } },
  });
  const current = new Map(now.map((t) => [t.id, t]));
  const milestoneOf = (taskId: string) => current.get(taskId)?.milestone?.name ?? null;
  const movedTo = (taskId: string) => {
    const t = current.get(taskId);
    if (!t || t.sprintId === sprint.id) return null;
    return t.sprint?.name ?? "Backlog";
  };

  const toTask = (t: { wbsNumber: string; title: string; storyPoints: number; milestone: { name: string } | null }): ReportTask => ({
    wbsNumber: t.wbsNumber,
    title: t.title,
    milestone: t.milestone?.name ?? null,
    storyPoints: t.storyPoints,
  });

  let plan: SprintReportData["plan"] = null;
  if (planOnly) {
    plan = { name: sprint.name, goal: sprint.goal, periodStart: sprint.startDate.toISOString(), periodEnd: sprint.endDate.toISOString(), tasks: sprint.tasks.map(toTask).sort(byWbs) };
  } else {
    const next = await prisma.sprint.findFirst({
      where: { projectId, id: { not: sprint.id }, closedAt: null, startDate: { gte: sprint.startDate } },
      orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
      include: { tasks: { include: { milestone: { select: { name: true } } } } },
    });
    if (next) plan = { name: next.name, goal: next.goal, periodStart: next.startDate.toISOString(), periodEnd: next.endDate.toISOString(), tasks: next.tasks.map(toTask).sort(byWbs) };
  }

  const split = planOnly
    ? { completed: [], carryOver: [], velocity: { plannedTasks: 0, completedTasks: 0, carriedTasks: 0, completionRate: null, plannedPoints: 0, earnedPoints: 0 } }
    : splitSprintTasks(entries, { milestoneOf, movedTo });

  const base = {
    projectName: sprint.project.name,
    sprintName: sprint.name,
    periodStart: sprint.startDate.toISOString(),
    periodEnd: sprint.endDate.toISOString(),
    preparedBy: actor.name,
    reportDate: today(),
    goal: sprint.goal,
    planOnly,
    closed,
    ...split,
    pmNote: clean(input.pmNote, 3000),
    feedback: clean(input.feedback, 3000),
    meetingLink: clean(input.meetingLink, 500),
    plan,
  };
  return { ...base, summary: planOnly ? "" : sprintSummary(base) };
}

// --- UAT report ---

export async function buildUatReportData(projectId: string, releaseId: string | null, actor: CurrentUser, pmNote?: string | null): Promise<UatReportData> {
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  const release = releaseId ? await prisma.release.findFirst({ where: { id: releaseId, projectId } }) : null;
  if (releaseId && !release) throw new UserError("That release isn't on this project.");
  const releaseLabel = (r: { version: string; name: string }) => (r.name && r.name !== r.version ? `${r.version} — ${r.name}` : r.version);

  const scope = release ? { releaseId: release.id } : {};
  const [cases, defects, releases] = await Promise.all([
    prisma.uatCase.findMany({
      where: { projectId, ...scope },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      select: { code: true, title: true, priority: true, status: true, executedDate: true, release: { select: { version: true, name: true } } },
    }),
    prisma.uatDefect.findMany({
      where: { projectId, ...scope },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
      select: {
        code: true,
        title: true,
        severity: true,
        status: true,
        targetFixDate: true,
        ownerPerson: { select: { name: true } },
        uatCase: { select: { code: true } },
        release: { select: { version: true, name: true } },
      },
    }),
    release
      ? Promise.resolve([release])
      : prisma.release.findMany({
          where: { projectId, OR: [{ uatCases: { some: {} } }, { uatDefects: { some: {} } }, { uatSignoffStatus: { not: "Pending" } }] },
          orderBy: [{ releaseDate: "asc" }, { createdAt: "asc" }],
        }),
  ]);

  return {
    projectName: project.name,
    scope: release ? `Release ${releaseLabel(release)}` : "All releases",
    preparedBy: actor.name,
    reportDate: today(),
    cases: cases.map((c) => ({
      code: c.code,
      title: c.title,
      priority: c.priority,
      status: c.status,
      executedDate: c.executedDate?.toISOString() ?? null,
      release: c.release ? releaseLabel(c.release) : null,
    })),
    defects: defects.map((d) => ({
      code: d.code,
      title: d.title,
      severity: d.severity,
      status: d.status,
      owner: d.ownerPerson?.name ?? null,
      targetFixDate: d.targetFixDate?.toISOString() ?? null,
      caseCode: d.uatCase?.code ?? null,
      release: d.release ? releaseLabel(d.release) : null,
    })),
    signoffs: releases.map((r) => ({ release: releaseLabel(r), status: r.uatSignoffStatus, date: r.uatSignoffDate?.toISOString() ?? null, feedback: r.uatFeedback })),
    pmNote: clean(pmNote, 3000),
  };
}

// --- CPI report ---

export async function buildCpiReportData(projectId: string, actor: CurrentUser): Promise<CpiReportData> {
  const [project, sprints, tasks, competencies] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
    prisma.sprint.findMany({
      where: { projectId, startedAt: { not: null } },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      include: {
        tasks: true,
        allocations: { include: { person: { select: { name: true, competency: { select: { multiplier: true } } } } } },
      },
    }),
    prisma.wbsTask.findMany({
      where: { projectId },
      select: { wbsNumber: true, title: true, storyPoints: true, pctComplete: true, milestone: { select: { name: true } }, sprint: { select: { name: true } } },
    }),
    prisma.competency.findMany({ orderBy: { multiplier: "asc" }, select: { level: true, multiplier: true } }),
  ]);

  const totals = toSprintsForTotals(sprints);
  return {
    projectName: project.name,
    preparedBy: actor.name,
    reportDate: today(),
    sprints: sprints.map((s, i) => {
      const t = totals[i];
      const entries = s.closedAt ? t.frozenEntries : [...t.liveEntries, ...t.departedEntries];
      const { plannedValue, earnedValue, actualValue } = sprintTotalsFor(t);
      return {
        name: s.name,
        start: s.startDate.toISOString(),
        end: s.endDate.toISOString(),
        status: s.closedAt ? ("Closed" as const) : ("Open" as const),
        workingDays: workingDaysBetween(s.startDate.toISOString(), s.endDate.toISOString()),
        people: s.allocations
          .map((a) => ({ name: a.person.name, multiplier: a.person.competency?.multiplier ?? null, engagement: a.allocationPct, hours: a.jiraHours }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        tasks: entries
          .map((e) => ({ wbsNumber: e.wbsNumber, title: e.title, storyPoints: e.storyPoints, pctComplete: e.pctComplete, hours: e.sprintOwnHours }))
          .sort(byWbs),
        pv: plannedValue,
        ev: earnedValue,
        ac: actualValue,
      };
    }),
    wbs: tasks
      .map((t) => ({ wbsNumber: t.wbsNumber, title: t.title, storyPoints: t.storyPoints, milestone: t.milestone?.name ?? null, sprint: t.sprint?.name ?? null, pctComplete: t.pctComplete }))
      .sort(byWbs),
    competencies,
  };
}

// --- Storing and rendering ---

export async function generateProjectReport(input: {
  projectId: string;
  kind: ProjectReportKind;
  sprintId?: string | null;
  releaseId?: string | null;
  sprintInput?: SprintReportInput;
  /** The UAT report's note on blockers and risks. */
  uatNote?: string | null;
  actor: CurrentUser;
  /** Made by the portal when `actor` closed the sprint. */
  automatic?: boolean;
}): Promise<{ id: string; title: string }> {
  const { projectId, kind, actor } = input;
  let data: Prisma.InputJsonValue;
  let title: string;
  let sprintId: string | null = null;
  let releaseId: string | null = null;

  if (kind === "SPRINT") {
    if (!input.sprintId) throw new UserError("Choose the sprint.");
    const d = await buildSprintReportData(projectId, input.sprintId, input.sprintInput ?? {}, actor);
    data = d as unknown as Prisma.InputJsonValue;
    title = d.planOnly ? `${d.sprintName} plan` : d.sprintName;
    sprintId = input.sprintId;
  } else if (kind === "UAT") {
    const d = await buildUatReportData(projectId, input.releaseId ?? null, actor, input.uatNote);
    if (d.cases.length === 0 && d.defects.length === 0) throw new UserError(`There are no UAT cases or defects for ${d.scope === "All releases" ? "this project" : d.scope} yet.`);
    data = d as unknown as Prisma.InputJsonValue;
    title = d.scope;
    releaseId = input.releaseId ?? null;
  } else {
    const d = await buildCpiReportData(projectId, actor);
    if (d.sprints.length === 0) throw new UserError("No sprint has started yet, so there's nothing to measure.");
    data = d as unknown as Prisma.InputJsonValue;
    const newest = d.sprints[0].name;
    const oldest = d.sprints[d.sprints.length - 1].name;
    title = d.sprints.length === 1 ? newest : `${oldest} to ${newest}`;
  }

  const row = await prisma.projectReport.create({
    data: { projectId, kind, title, sprintId, releaseId, data, trigger: input.automatic ? "sprint-close" : "manual", createdBy: input.automatic ? AUTOMATIC : actor.name },
    select: { id: true },
  });
  await writeAudit({
    actor,
    projectId,
    action: "create",
    entityType: "ProjectReport",
    entityId: row.id,
    summary: `Made the ${KIND_LABEL[kind].toLowerCase()} (${title})${input.automatic ? " when the sprint closed" : ""}`,
  });
  return { id: row.id, title };
}

export const KIND_LABEL: Record<ProjectReportKind, string> = { SPRINT: "Sprint report", UAT: "UAT report", CPI: "CPI report" };

/** Builds the file for a stored report. Competency multipliers go only into a Super Admin's CPI report. */
export function renderProjectReport(
  report: { kind: string; data: unknown },
  viewer: AccessSubject
): { body: Buffer; fileName: string; contentType: string } {
  if (report.kind === "SPRINT") {
    const d = report.data as SprintReportData;
    return { body: buildSprintReportDocx(d), fileName: sprintReportFileName(d.projectName, d.planOnly ? `${d.sprintName} Plan` : d.sprintName), contentType: DOCX };
  }
  if (report.kind === "UAT") {
    const d = report.data as UatReportData;
    return { body: buildUatReportDocx(d), fileName: uatReportFileName(d.projectName, d.scope), contentType: DOCX };
  }
  if (report.kind === "CPI") {
    const d = report.data as CpiReportData;
    return { body: buildCpiReportXlsx(d, { showMultipliers: can(viewer, "rates.competency") }), fileName: cpiReportFileName(d.projectName), contentType: XLSX };
  }
  throw new UserError(`Unknown report kind ${report.kind}`);
}

/**
 * Called by closeSprint: makes the sprint report (prepared by whoever closed
 * the sprint) and tells the project's PMs it's ready to read through. Never
 * throws: a failed report must not undo or block closing the sprint.
 */
export async function makeSprintReportOnClose(projectId: string, sprintId: string, sprintName: string, closedBy: CurrentUser): Promise<void> {
  try {
    const { id } = await generateProjectReport({ projectId, kind: "SPRINT", sprintId, actor: closedBy, automatic: true });
    await notify({
      userIds: await projectPmUserIds(projectId),
      projectId,
      type: "REPORT_READY",
      title: `${sprintName} report is ready`,
      body: "Made when the sprint closed. Read it through before sending it to the client; to add the client's feedback or a note, make it again on the Reports page.",
      href: `/projects/${projectId}/reports`,
      dedupeKey: `sprint-report:${id}`,
    });
  } catch (err) {
    console.error(`[reports] couldn't make the sprint report for sprint ${sprintId}:`, err);
  }
}
