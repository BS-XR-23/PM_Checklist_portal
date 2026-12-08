import "server-only";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/rbac";
import { appBaseUrl } from "@/lib/email";
import { getSystemActor } from "@/lib/system-actor";
import { ruleForItem, type AutoSnapshot, type RuleFacts } from "@/lib/checklist-rules-core";

const filled = (values: (string | null)[]) => values.filter((v) => v && v.trim() !== "").length;

/** Everything the rules look at, for one project, in a handful of queries. */
export async function gatherRuleFacts(projectId: string): Promise<RuleFacts> {
  const [project, pmPlan, wbsCount, estimated, datedMilestones, sprintsWithTasks, prodDeploy] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { endDate: true } }),
    prisma.pMPlan.findUnique({ where: { projectId } }),
    prisma.wbsTask.count({ where: { projectId } }),
    prisma.wbsTask.count({ where: { projectId, storyPoints: { gt: 0 } } }),
    prisma.milestone.count({ where: { projectId, plannedDate: { not: null } } }),
    prisma.sprint.count({ where: { projectId, tasks: { some: {} } } }),
    prisma.release.findFirst({
      where: { projectId, type: "PRODUCTION", deploymentStatus: "Deployed" },
      orderBy: [{ releaseDate: "desc" }, { updatedAt: "desc" }],
      select: { version: true, releaseDate: true },
    }),
  ]);
  const charter = pmPlan
    ? [pmPlan.charterObjective, pmPlan.charterScopeIn, pmPlan.charterScopeOut, pmPlan.charterSuccessCriteria, pmPlan.charterTimeline, pmPlan.charterBudget, pmPlan.charterAssumptions, pmPlan.charterPmAuthority]
    : [];
  const method = pmPlan ? [pmPlan.methodApproach, pmPlan.methodCadence, pmPlan.methodCeremonies, pmPlan.methodTools, pmPlan.methodRoles, pmPlan.methodChangeMgmt] : [];
  return {
    pmPlan: pmPlan ? { charterFilled: filled(charter), charterTotal: charter.length, methodFilled: filled(method), methodTotal: method.length } : null,
    wbs: { count: wbsCount, estimated },
    projectEndDate: project?.endDate ?? null,
    datedMilestones,
    sprintsWithTasks,
    prodDeploy: prodDeploy ? { version: prodDeploy.version, date: prodDeploy.releaseDate } : null,
  };
}

/**
 * Completes every open checklist item on the project whose rule's evidence
 * is now in the portal. Returns how many items it completed.
 */
export async function applyChecklistRules(projectId: string): Promise<number> {
  const items = await prisma.checklistItem.findMany({
    where: { projectId, isRecurring: false, autoOptOut: false, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] }, qmsRefs: { isEmpty: false } },
  });
  const candidates = items.map((item) => ({ item, rule: ruleForItem(item) })).filter((c) => c.rule);
  if (candidates.length === 0) return 0;

  const facts = await gatherRuleFacts(projectId);
  const actor = await getSystemActor();
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  let completed = 0;

  for (const { item, rule } of candidates) {
    const result = rule!.evaluate(facts);
    if (!result) continue;
    const snapshot: AutoSnapshot = { status: item.status, actualDate: item.actualDate?.toISOString() ?? null, link: item.link, notes: item.notes };
    // Guarded on the status we read, so a PM's edit in between wins.
    const updated = await prisma.checklistItem.updateMany({
      where: { id: item.id, status: item.status, autoOptOut: false },
      data: {
        status: "COMPLETED",
        actualDate: result.date ?? today,
        link: item.link ?? `${appBaseUrl()}/projects/${projectId}/${result.path}`,
        notes: item.notes?.trim() ? item.notes : result.note,
        autoRule: rule!.id,
        autoSnapshot: snapshot,
      },
    });
    if (updated.count === 0) continue;
    completed++;
    await writeAudit({
      actor,
      projectId,
      action: "update",
      entityType: "ChecklistItem",
      entityId: item.id,
      summary: `Completed "${item.itemText.slice(0, 60)}" automatically (${rule!.label})`,
      diff: { before: snapshot, rule: rule!.id },
    });
  }

  if (completed > 0) {
    try {
      revalidatePath(`/projects/${projectId}`, "layout");
      revalidatePath("/projects");
      revalidatePath("/portfolio");
      revalidatePath("/my-work");
    } catch {
      // Outside a request (a script): nothing to revalidate.
    }
  }
  return completed;
}

/** The 30-minute job: runs the rules on every active project. */
export async function runChecklistRules(): Promise<string> {
  const projects = await prisma.project.findMany({ where: { status: "ACTIVE", deletedAt: null }, select: { id: true } });
  let total = 0;
  let touched = 0;
  for (const p of projects) {
    const n = await applyChecklistRules(p.id);
    total += n;
    if (n > 0) touched++;
  }
  return `Checked ${projects.length} project(s); completed ${total} item(s) on ${touched}.`;
}
