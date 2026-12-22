"use server";

import { revalidatePath } from "next/cache";
import sanitizeHtml from "sanitize-html";
import { prisma } from "@/lib/prisma";
import { parseDateInput } from "@/lib/format";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { isPmPlanScalarField, cleanRowUpdate, type PmPlanScalarField, type PmPlanRowKind } from "@/lib/pm-plan-rules";
import { autofillPmPlan, type AutofillResult } from "@/lib/pm-plan-autofill";
import { UserError } from "@/lib/user-error";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { CHARTER_DRAFT_FIELDS, isCharterDraftField, mergeDraft, plainText, type CharterDraftField, type DraftMode } from "@/lib/pm-plan-ai";

export type { PmPlanScalarField } from "@/lib/pm-plan-rules";

// Table edits count as plan edits for the header's "Last Updated" — the
// @updatedAt column only moves when the PMPlan row itself is written.
async function touchPlan(pmPlanId: string) {
  await prisma.pMPlan.update({ where: { id: pmPlanId }, data: { updatedAt: new Date() } });
}

function revalidatePmPlan(projectId: string) {
  revalidatePath(`/projects/${projectId}/pm-plan`);
  revalidatePath(`/projects/${projectId}/activity`);
}

async function authorizeByPmPlanId(pmPlanId: string) {
  const pmPlan = await prisma.pMPlan.findUniqueOrThrow({ where: { id: pmPlanId } });
  const user = await requireModuleWrite(pmPlan.projectId, "PM_PLAN");
  return { user, projectId: pmPlan.projectId };
}

// The subset of PmPlanScalarField edited as rich text (RichTextEditor, see
// components/ui/rich-text-editor.tsx) rather than a plain input — every
// PlanField the page renders with its default multiline=true. Their stored
// value is an HTML string a WRITE user's browser produced, and other
// viewers' browsers render it back via dangerouslySetInnerHTML (RichTextView),
// so it's sanitized here on the way in rather than trusting the client.
const RICH_TEXT_FIELDS = new Set<PmPlanScalarField>([
  "rationale",
  "charterObjective",
  "charterScopeIn",
  "charterScopeOut",
  "charterSuccessCriteria",
  "charterAssumptions",
  "charterPmAuthority",
  "methodCeremonies",
  "methodRoles",
  "methodChangeMgmt",
  "testEntryCriteria",
  "testExitCriteria",
  "testDefectMgmt",
  "testUatProcess",
  "testDeliverables",
  "deployReleaseStrategy",
  "deploySteps",
  "deployRollback",
  "deployGoliveChecklist",
  "deployMonitoring",
  "escalationPath",
]);

const RICH_TEXT_ALLOWED_TAGS = ["p", "strong", "em", "s", "ul", "ol", "li", "a", "br"];

function sanitizeRichText(value: string): string {
  return sanitizeHtml(value, {
    allowedTags: RICH_TEXT_ALLOWED_TAGS,
    allowedAttributes: { a: ["href", "target", "rel"] },
    allowedSchemes: ["http", "https", "mailto"],
    transformTags: {
      a: sanitizeHtml.simpleTransform("a", { target: "_blank", rel: "noopener noreferrer" }),
    },
  });
}

export async function updatePmPlanField(pmPlanId: string, projectId: string, field: PmPlanScalarField, value: string) {
  // Guessed-ID fix: authorize against the plan's real project.
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  // The browser picks the field name — only real plan text fields, never
  // projectId/id (which would move or break the plan).
  if (!isPmPlanScalarField(field)) throw new UserError(`"${field}" isn't a PM Plan field.`);

  if (field === "planDate") {
    await prisma.pMPlan.update({ where: { id: pmPlanId }, data: { planDate: parseDateInput(value) } });
  } else {
    const stored = RICH_TEXT_FIELDS.has(field) ? sanitizeRichText(value) : value;
    await prisma.pMPlan.update({ where: { id: pmPlanId }, data: { [field]: stored || null } });
  }

  await writeAudit({ actor: user, projectId: realProjectId, action: "update", entityType: "PMPlan", entityId: pmPlanId, summary: `Updated PM Plan field "${field}"` });

  revalidatePmPlan(realProjectId);
}

// --- Stakeholder rows ---

export async function addStakeholderRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.stakeholderRow.count({ where: { pmPlanId } });
  await prisma.stakeholderRow.create({
    data: { pmPlanId, order: count, stakeholder: "New stakeholder", role: "", responsibility: "", accessRequired: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "StakeholderRow", summary: "Added a stakeholder row" });
  revalidatePmPlan(realProjectId);
}

export async function updateStakeholderRow(
  id: string,
  projectId: string,
  data: Partial<{
    stakeholder: string;
    personId: string | null;
    role: string;
    responsibility: string;
    accessRequired: string;
    influence: string;
    interest: string;
  }>
) {
  const existing = await prisma.stakeholderRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("stakeholder" satisfies PmPlanRowKind, data);
  await prisma.stakeholderRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "StakeholderRow", entityId: id, summary: "Updated a stakeholder row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteStakeholderRow(id: string, _projectId: string) {
  const existing = await prisma.stakeholderRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.stakeholderRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "StakeholderRow", entityId: id, summary: "Deleted a stakeholder row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

// --- Communications rows ---

export async function addCommsRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.commsRow.count({ where: { pmPlanId } });
  await prisma.commsRow.create({
    data: { pmPlanId, order: count, audience: "New audience", frequency: "", channel: "", content: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "CommsRow", summary: "Added a communications row" });
  revalidatePmPlan(realProjectId);
}

export async function updateCommsRow(
  id: string,
  projectId: string,
  data: Partial<{ audience: string; frequency: string; channel: string; content: string; personId: string | null }>
) {
  const existing = await prisma.commsRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("comms" satisfies PmPlanRowKind, data);
  await prisma.commsRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "CommsRow", entityId: id, summary: "Updated a communications row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteCommsRow(id: string, _projectId: string) {
  const existing = await prisma.commsRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.commsRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "CommsRow", entityId: id, summary: "Deleted a communications row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

// --- RACI rows ---

export async function addRaciRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.raciRow.count({ where: { pmPlanId } });
  await prisma.raciRow.create({
    data: { pmPlanId, order: count, activity: "New activity", pm: "", tl: "", ba: "", leadEng: "", creativeLead: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "RaciRow", summary: "Added a RACI row" });
  revalidatePmPlan(realProjectId);
}

export async function updateRaciRow(
  id: string,
  projectId: string,
  data: Partial<{ activity: string; pm: string; tl: string; ba: string; leadEng: string; creativeLead: string }>
) {
  const existing = await prisma.raciRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("raci" satisfies PmPlanRowKind, data);
  await prisma.raciRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "RaciRow", entityId: id, summary: "Updated a RACI row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteRaciRow(id: string, _projectId: string) {
  const existing = await prisma.raciRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.raciRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "RaciRow", entityId: id, summary: "Deleted a RACI row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

// --- Timeline rows ---

export async function addTimelineRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.timelineRow.count({ where: { pmPlanId } });
  await prisma.timelineRow.create({
    data: { pmPlanId, order: count, phase: "New phase", start: "", end: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "TimelineRow", summary: "Added a timeline row" });
  revalidatePmPlan(realProjectId);
}

export async function updateTimelineRow(
  id: string,
  projectId: string,
  data: Partial<{ phase: string; start: string; end: string; status: string }>
) {
  const existing = await prisma.timelineRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("timeline" satisfies PmPlanRowKind, data);
  await prisma.timelineRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "TimelineRow", entityId: id, summary: "Updated a timeline row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteTimelineRow(id: string, _projectId: string) {
  const existing = await prisma.timelineRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.timelineRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "TimelineRow", entityId: id, summary: "Deleted a timeline row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

// --- Deliverable rows ---

export async function addDeliverableRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.deliverableRow.count({ where: { pmPlanId } });
  await prisma.deliverableRow.create({
    data: { pmPlanId, order: count, deliverable: "New deliverable", acceptanceEvidence: "", owner: "", target: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "DeliverableRow", summary: "Added a deliverable row" });
  revalidatePmPlan(realProjectId);
}

export async function updateDeliverableRow(
  id: string,
  projectId: string,
  data: Partial<{ deliverable: string; acceptanceEvidence: string; owner: string; target: string }>
) {
  const existing = await prisma.deliverableRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("deliverable" satisfies PmPlanRowKind, data);
  await prisma.deliverableRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "DeliverableRow", entityId: id, summary: "Updated a deliverable row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteDeliverableRow(id: string, _projectId: string) {
  const existing = await prisma.deliverableRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.deliverableRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "DeliverableRow", entityId: id, summary: "Deleted a deliverable row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

// --- Resource rows ---

export async function addResourceRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.resourceRow.count({ where: { pmPlanId } });
  await prisma.resourceRow.create({
    data: { pmPlanId, order: count, role: "New role", allocation: "", responsibility: "", backup: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "ResourceRow", summary: "Added a resource row" });
  revalidatePmPlan(realProjectId);
}

export async function updateResourceRow(
  id: string,
  projectId: string,
  data: Partial<{ role: string; allocation: string; responsibility: string; backup: string }>
) {
  const existing = await prisma.resourceRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("resource" satisfies PmPlanRowKind, data);
  await prisma.resourceRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "ResourceRow", entityId: id, summary: "Updated a resource row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteResourceRow(id: string, _projectId: string) {
  const existing = await prisma.resourceRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.resourceRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "ResourceRow", entityId: id, summary: "Deleted a resource row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

// --- Gate rows ---

const DEFAULT_GATES = [
  { gate: "G0 Initiation", requiredEvidence: "Charter, sponsor, PO, PM, initial scope", exitCondition: "Approved" },
  { gate: "G1 Planning", requiredEvidence: "Scope, schedule, resources, risks, budget, comms, RACI", exitCondition: "Baseline approved" },
  { gate: "G2 Build Ready", requiredEvidence: "Requirements/design baseline, environment, DoR", exitCondition: "Ready" },
  { gate: "G3 QA Ready", requiredEvidence: "Feature complete, test plan, staging ready", exitCondition: "QA accepts build" },
  { gate: "G4 UAT Ready", requiredEvidence: "Release candidate, test evidence, UAT plan/users", exitCondition: "PO accepts UAT entry" },
  { gate: "G5 Release Ready", requiredEvidence: "UAT sign-off, release/rollback checklist, production readiness", exitCondition: "Release approved" },
  { gate: "G6 Closure", requiredEvidence: "Handover, final acceptance, financial/contract closure, lessons learned", exitCondition: "Closure approved" },
] as const;

export async function addGateRow(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.gateRow.count({ where: { pmPlanId } });
  await prisma.gateRow.create({
    data: { pmPlanId, order: count, gate: "New gate", requiredEvidence: "", exitCondition: "" },
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "GateRow", summary: "Added a gate row" });
  revalidatePmPlan(realProjectId);
}

// Bulk-seeds the standard PMO G0-G6 gates in one go, so nobody has to
// hand-type the same 7 rows every project — only offered while the table is
// still empty (the caller checks rows.length === 0), so it can't be used to
// duplicate an already-customized list.
export async function seedDefaultGateRows(pmPlanId: string, _projectId: string) {
  const { user, projectId: realProjectId } = await authorizeByPmPlanId(pmPlanId);
  const count = await prisma.gateRow.count({ where: { pmPlanId } });
  if (count > 0) return;
  await prisma.gateRow.createMany({
    data: DEFAULT_GATES.map((g, i) => ({ pmPlanId, order: i, ...g })),
  });
  await touchPlan(pmPlanId);
  await writeAudit({ actor: user, projectId: realProjectId, action: "create", entityType: "GateRow", summary: "Loaded the standard G0-G6 PMO gates" });
  revalidatePmPlan(realProjectId);
}

export async function updateGateRow(
  id: string,
  projectId: string,
  data: Partial<{ gate: string; requiredEvidence: string; exitCondition: string; status: string }>
) {
  const existing = await prisma.gateRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  const clean = cleanRowUpdate("gate" satisfies PmPlanRowKind, data);
  await prisma.gateRow.update({ where: { id }, data: clean });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "update", entityType: "GateRow", entityId: id, summary: "Updated a gate row", diff: { before: existing, changes: clean } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

export async function deleteGateRow(id: string, _projectId: string) {
  const existing = await prisma.gateRow.findUniqueOrThrow({ where: { id }, include: { pmPlan: true } });
  const user = await requireModuleWrite(existing.pmPlan.projectId, "PM_PLAN");
  await prisma.gateRow.delete({ where: { id } });
  await touchPlan(existing.pmPlanId);
  await writeAudit({ actor: user, projectId: existing.pmPlan.projectId, action: "delete", entityType: "GateRow", entityId: id, summary: "Deleted a gate row", diff: { before: existing } });
  revalidatePmPlan(existing.pmPlan.projectId);
}

/**
 * Fills the plan's empty fields and tables from project data and BS23's
 * standard delivery text (lib/pm-plan-autofill.ts). Never overwrites.
 */
export async function autofillPmPlanAction(projectId: string): Promise<AutofillResult> {
  const user = await requireModuleWrite(projectId, "PM_PLAN");
  const result = await autofillPmPlan(projectId);
  const pmPlan = await prisma.pMPlan.findUnique({ where: { projectId }, select: { id: true } });
  if (pmPlan) await touchPlan(pmPlan.id);
  await writeAudit({
    actor: user,
    projectId,
    action: "update",
    entityType: "PMPlan",
    entityId: pmPlan?.id ?? null,
    summary: `Auto-filled the PM Plan: ${result.fields} field(s), ${result.stakeholders} stakeholder link(s), ${result.resources} resource row(s), ${result.timeline} timeline phase(s)`,
  });
  revalidatePmPlan(projectId);
  return result;
}

/**
 * Saves the AI charter draft ("Draft from a brief", lib/pm-plan-ai.ts) the
 * PM reviewed: each field is filled, added below what's written, or
 * replaced, worked out here against the stored text so a page opened
 * earlier can't wipe a newer edit. The project's PM or a Super Admin only,
 * like every AI draft. Returns the fields changed.
 */
export async function applyCharterDraft(projectId: string, parts: { field: string; html: string; mode: string }[]): Promise<number> {
  const user = await requireModuleWrite(projectId, "PM_PLAN");
  if (!(await aiAssistantAllowed(user, projectId, "PM_PLAN"))) throw new UserError("The AI assistant isn't available here.");
  if (!Array.isArray(parts) || parts.length === 0) throw new UserError("Tick at least one line to save.");
  const pmPlan = await prisma.pMPlan.findUnique({ where: { projectId } });
  if (!pmPlan) throw new UserError("This project has no PM Plan yet.");

  const data: Partial<Record<CharterDraftField, string | null>> = {};
  for (const p of parts) {
    if (!isCharterDraftField(p.field)) throw new UserError(`"${p.field}" isn't a charter field the AI drafts.`);
    if (p.mode !== "replace" && p.mode !== "add") throw new UserError("Choose whether the draft replaces or adds to what's written.");
    if (typeof p.html !== "string" || p.html.length > 20000) throw new UserError("The draft for one field is too long.");
    const html = sanitizeRichText(p.html);
    if (!plainText(html)) continue;
    const merged = mergeDraft(pmPlan[p.field], html, p.mode as DraftMode);
    data[p.field] = sanitizeRichText(merged) || null;
  }
  const changed = Object.keys(data) as CharterDraftField[];
  if (changed.length === 0) throw new UserError("Tick at least one line to save.");

  await prisma.pMPlan.update({ where: { id: pmPlan.id }, data });
  const labels = CHARTER_DRAFT_FIELDS.filter((d) => changed.includes(d.field)).map((d) => d.label);
  await writeAudit({ actor: user, projectId, action: "update", entityType: "PMPlan", entityId: pmPlan.id, summary: `Saved an AI charter draft: ${labels.join(", ")}` });
  revalidatePmPlan(projectId);
  return changed.length;
}
