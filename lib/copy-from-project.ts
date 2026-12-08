import "server-only";
import { prisma } from "@/lib/prisma";
import { PM_PLAN_SCALAR_FIELDS, type PmPlanScalarField } from "@/lib/pm-plan-rules";
import { isRiskOpen } from "@/lib/risks";

// "Start from a past project" (Setup tab). Each part copies only into an
// empty section of the new project, so nothing a PM has entered is ever
// duplicated or overwritten, and copies carry no dates, progress, owners,
// invoices or sign-offs — those belong to the new project.

export const COPY_PARTS = ["milestones", "wbs", "risks", "pmPlan"] as const;
export type CopyPart = (typeof COPY_PARTS)[number];

export const COPY_PART_LABELS: Record<CopyPart, string> = {
  milestones: "Client milestones (names, types, acceptance criteria, payment %)",
  wbs: "WBS skeleton (WBS #, titles, story points)",
  risks: "Open risks (description, probability, impact, mitigation)",
  pmPlan: "PM Plan text (charter, methodology, test and deployment plans)",
};

export type CopyResult = { part: CopyPart; copied: number; skipped?: string };

// Plan fields that describe this project rather than how the team works.
const PLAN_FIELDS_NOT_COPIED: readonly PmPlanScalarField[] = ["preparedBy", "planDate", "version", "charterTimeline", "charterBudget"];
const PLAN_TEXT_FIELDS = PM_PLAN_SCALAR_FIELDS.filter((f) => !PLAN_FIELDS_NOT_COPIED.includes(f)) as Exclude<
  PmPlanScalarField,
  "preparedBy" | "planDate" | "version" | "charterTimeline" | "charterBudget"
>[];

async function copyMilestones(sourceId: string, targetId: string): Promise<CopyResult> {
  if ((await prisma.milestone.count({ where: { projectId: targetId } })) > 0) return { part: "milestones", copied: 0, skipped: "this project already has milestones" };
  const source = await prisma.milestone.findMany({ where: { projectId: sourceId }, orderBy: { order: "asc" }, include: { payment: { select: { paymentPct: true } } } });
  for (const m of source) {
    await prisma.milestone.create({
      data: {
        projectId: targetId,
        name: m.name,
        type: m.type,
        description: m.description,
        acceptanceCriteria: m.acceptanceCriteria,
        order: m.order,
        ...(m.payment && m.payment.paymentPct > 0 ? { payment: { create: { paymentPct: m.payment.paymentPct } } } : {}),
      },
    });
  }
  return { part: "milestones", copied: source.length };
}

async function copyWbs(sourceId: string, targetId: string): Promise<CopyResult> {
  if ((await prisma.wbsTask.count({ where: { projectId: targetId } })) > 0) return { part: "wbs", copied: 0, skipped: "this project already has WBS tasks" };
  const source = await prisma.wbsTask.findMany({ where: { projectId: sourceId }, orderBy: { createdAt: "asc" }, select: { wbsNumber: true, title: true, storyPoints: true } });
  if (source.length) await prisma.wbsTask.createMany({ data: source.map((t) => ({ projectId: targetId, ...t })) });
  return { part: "wbs", copied: source.length };
}

async function copyRisks(sourceId: string, targetId: string): Promise<CopyResult> {
  if ((await prisma.riskItem.count({ where: { projectId: targetId } })) > 0) return { part: "risks", copied: 0, skipped: "this project already has risks" };
  const source = (await prisma.riskItem.findMany({ where: { projectId: sourceId }, orderBy: { order: "asc" } })).filter((r) => isRiskOpen(r.status));
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  if (source.length) {
    await prisma.riskItem.createMany({
      data: source.map((r, i) => ({
        projectId: targetId,
        type: r.type,
        category: r.category,
        description: r.description,
        probability: r.probability,
        impact: r.impact,
        mitigation: r.mitigation,
        status: "Open",
        dateRaised: today,
        order: i,
      })),
    });
  }
  return { part: "risks", copied: source.length };
}

async function copyPmPlan(sourceId: string, targetId: string): Promise<CopyResult> {
  const [source, target] = await Promise.all([prisma.pMPlan.findUnique({ where: { projectId: sourceId } }), prisma.pMPlan.findUnique({ where: { projectId: targetId } })]);
  if (!source || !target) return { part: "pmPlan", copied: 0, skipped: "one of the projects has no PM Plan" };
  const data: Partial<Record<(typeof PLAN_TEXT_FIELDS)[number], string>> = {};
  for (const field of PLAN_TEXT_FIELDS) {
    const from = source[field];
    const to = target[field];
    if (typeof from === "string" && from.trim() && !(typeof to === "string" && to.trim())) data[field] = from;
  }
  const count = Object.keys(data).length;
  if (count) await prisma.pMPlan.update({ where: { id: target.id }, data });
  return { part: "pmPlan", copied: count, ...(count === 0 ? { skipped: "no empty fields to fill" } : {}) };
}

export async function copyFromProject(sourceId: string, targetId: string, parts: CopyPart[]): Promise<CopyResult[]> {
  const results: CopyResult[] = [];
  for (const part of parts) {
    if (part === "milestones") results.push(await copyMilestones(sourceId, targetId));
    if (part === "wbs") results.push(await copyWbs(sourceId, targetId));
    if (part === "risks") results.push(await copyRisks(sourceId, targetId));
    if (part === "pmPlan") results.push(await copyPmPlan(sourceId, targetId));
  }
  return results;
}
