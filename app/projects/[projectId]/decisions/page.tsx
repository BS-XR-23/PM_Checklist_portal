import { notFound } from "next/navigation";
import { MeetingNotesButton } from "./meeting-notes-dialog";
import clsx from "clsx";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, requireUser } from "@/lib/rbac";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { ActionItemsList } from "./action-items-list";
import { DecisionTimeline } from "./decision-timeline";
import { can } from "@/lib/access-core";

/**
 * Decisions & action items on one page — they come out of the same calls
 * and meetings. Each half is still its own module (DECISION_LOG /
 * ACTION_ITEMS) with its own access level; a viewer sees only the half (or
 * halves) they can reach.
 */
export default async function DecisionsPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const [decisionAccess, actionAccess, riskAccess, user] = await Promise.all([
    getModuleAccess(params.projectId, "DECISION_LOG"),
    getModuleAccess(params.projectId, "ACTION_ITEMS"),
    getModuleAccess(params.projectId, "RISK_REGISTER"),
    requireUser(),
  ]);
  if (decisionAccess === "NONE" && actionAccess === "NONE") notFound();
  const canWriteDecisions = decisionAccess === "WRITE";
  const canWriteActions = actionAccess === "WRITE";
  // Escalating is the TPM's write path, and the PM's and Super Admin's.
  const canEscalate = can(user, "projects.oversee") || (can(user, "projects.lead") && canWriteActions);

  const [rawDecisions, rawActions, people] = await Promise.all([
    decisionAccess !== "NONE"
      ? prisma.decisionLogItem.findMany({
          where: { projectId: params.projectId },
          orderBy: { order: "asc" },
          include: { decidedByPerson: { select: { id: true, name: true } } },
        })
      : Promise.resolve([]),
    actionAccess !== "NONE"
      ? prisma.actionItem.findMany({
          where: { projectId: params.projectId },
          orderBy: { order: "asc" },
          include: { ownerPerson: { select: { id: true, name: true } } },
        })
      : Promise.resolve([]),
    canWriteActions || canWriteDecisions ? prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const decisions = rawDecisions.map((d) => ({ ...d, decidedByPersonName: d.decidedByPerson?.name ?? null }));
  const actions = rawActions.map(({ escalatedAt, escalatedBy, escalationNote, ...a }) => ({
    ...a,
    ownerPersonName: a.ownerPerson?.name ?? null,
    escalation: escalatedAt ? { at: escalatedAt.toISOString(), by: escalatedBy, note: escalationNote } : null,
  }));
  const both = decisionAccess !== "NONE" && actionAccess !== "NONE";

  const canImportNotes = canWriteActions || canWriteDecisions;
  // "Read with AI" in the import: the project's PM or a Super Admin, with write on what the notes save into.
  const aiNotes = canImportNotes && ((await aiAssistantAllowed(user, params.projectId, "ACTION_ITEMS")) || (await aiAssistantAllowed(user, params.projectId, "DECISION_LOG")));

  return (
    <div className="space-y-4">
      {canImportNotes && (
        <div className="flex justify-end">
          <MeetingNotesButton projectId={params.projectId} people={people} allowed={{ action: canWriteActions, decision: canWriteDecisions, risk: riskAccess === "WRITE" }} ai={aiNotes} />
        </div>
      )}
    <div className={clsx("grid grid-cols-1 gap-6 items-start", both && "xl:grid-cols-5")}>
      {actionAccess !== "NONE" && (
        <div className={clsx(both && "xl:col-span-2")}>
          <ActionItemsList projectId={params.projectId} items={actions} canWrite={canWriteActions} canEscalate={canEscalate} people={people} />
        </div>
      )}
      {decisionAccess !== "NONE" && (
        <div className={clsx(both && "xl:col-span-3")}>
          <DecisionTimeline projectId={params.projectId} items={decisions} canWrite={canWriteDecisions} />
        </div>
      )}
    </div>
    </div>
  );
}
