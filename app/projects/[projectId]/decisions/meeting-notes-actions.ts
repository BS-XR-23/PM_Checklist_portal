"use server";

// Saves the drafts the PM confirmed from pasted meeting notes (Phase 3,
// lib/meeting-notes.ts). Each kind checks its own module's write access.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, requireProjectAccess, writeAudit } from "@/lib/rbac";
import { parseDateInput } from "@/lib/format";
import type { DraftKind } from "@/lib/meeting-notes";
import { UserError } from "@/lib/user-error";

export type ConfirmedDraft = { kind: DraftKind; text: string; ownerPersonId: string | null; dueDate: string | null };

const MODULE: Record<DraftKind, "ACTION_ITEMS" | "DECISION_LOG" | "RISK_REGISTER"> = { action: "ACTION_ITEMS", decision: "DECISION_LOG", risk: "RISK_REGISTER" };

export async function saveMeetingNotes(projectId: string, input: { meetingDate: string; title: string; drafts: ConfirmedDraft[] }): Promise<{ actions: number; decisions: number; risks: number }> {
  const user = await requireProjectAccess(projectId);
  const meetingDate = parseDateInput(input.meetingDate);
  if (!meetingDate) throw new UserError("Pick the meeting date.");
  if (input.drafts.length === 0) throw new UserError("Nothing to save.");
  if (input.drafts.length > 200) throw new UserError("Save up to 200 items at a time.");

  const kinds = Array.from(new Set(input.drafts.map((d) => d.kind)));
  for (const k of kinds) {
    if (!(k in MODULE)) throw new UserError("Unknown item type.");
    if ((await getModuleAccess(projectId, MODULE[k])) !== "WRITE") {
      throw new UserError(`You can't add ${k === "action" ? "action items" : k === "decision" ? "decisions" : "risks"} on this project. Untick those rows.`);
    }
  }
  const personIds = Array.from(new Set(input.drafts.map((d) => d.ownerPersonId).filter((x): x is string => !!x)));
  const known = new Set((await prisma.person.findMany({ where: { id: { in: personIds } }, select: { id: true } })).map((p) => p.id));
  const clean = input.drafts.map((d) => {
    const text = d.text.trim().slice(0, 2000);
    if (!text) throw new UserError("An item has no text.");
    return { ...d, text, ownerPersonId: d.ownerPersonId && known.has(d.ownerPersonId) ? d.ownerPersonId : null, due: parseDateInput(d.dueDate) };
  });
  const source = `From meeting notes${input.title.trim() ? ` "${input.title.trim().slice(0, 100)}"` : ""}, ${input.meetingDate}.`;

  const actions = clean.filter((d) => d.kind === "action");
  const decisions = clean.filter((d) => d.kind === "decision");
  const risks = clean.filter((d) => d.kind === "risk");
  const maxOrder = async (m: "action" | "decision" | "risk") =>
    m === "action"
      ? (await prisma.actionItem.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0
      : m === "decision"
        ? (await prisma.decisionLogItem.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0
        : (await prisma.riskItem.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0;

  if (actions.length) {
    const base = await maxOrder("action");
    await prisma.actionItem.createMany({ data: actions.map((a, i) => ({ projectId, order: base + i + 1, description: a.text, ownerPersonId: a.ownerPersonId, dueDate: a.due, notes: source })) });
  }
  if (decisions.length) {
    const base = await maxOrder("decision");
    await prisma.decisionLogItem.createMany({ data: decisions.map((d, i) => ({ projectId, order: base + i + 1, date: meetingDate, decision: d.text, decidedByPersonId: d.ownerPersonId, notes: source })) });
  }
  if (risks.length) {
    const base = await maxOrder("risk");
    await prisma.riskItem.createMany({ data: risks.map((r, i) => ({ projectId, order: base + i + 1, description: r.text, ownerPersonId: r.ownerPersonId, dateRaised: meetingDate, notes: source })) });
  }

  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "Import",
    summary: `Imported meeting notes (${input.meetingDate}): ${actions.length} action item(s), ${decisions.length} decision(s), ${risks.length} risk(s)`,
  });
  revalidatePath(`/projects/${projectId}/decisions`);
  revalidatePath(`/projects/${projectId}/risks`);
  revalidatePath(`/projects/${projectId}/dashboard`);
  return { actions: actions.length, decisions: decisions.length, risks: risks.length };
}
