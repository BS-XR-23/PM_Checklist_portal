"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { linkClient } from "@/lib/clients";
import { prisma } from "@/lib/prisma";
import { parseDateInput } from "@/lib/format";
import { requireUser, writeAudit, type CurrentUser } from "@/lib/rbac";
import { createProject } from "@/lib/create-project";
import { getUsdToBdtRate } from "@/lib/app-settings";
import { isLostReason, LOST_REASON_LABELS } from "@/lib/presales-stage";
import { stateChange, type DealState } from "@/lib/presales-history";
import { guessProjectType, type KeyPeople } from "@/lib/schedule";
import { normalizeLink } from "@/lib/checklist";
import { escapeHtml } from "@/lib/email-templates";
import { loadLeadSource } from "@/lib/presales-lead-source-server";
import type { Prisma, PresalesForecastCategory, PresalesStage, PresalesCurrency, PresalesSource, PresalesLeadType, PresalesLostReason } from "@prisma/client";
import { UserError } from "@/lib/user-error";
import { canWritePresales } from "@/lib/presales-pipeline";
import { can, canByLevel } from "@/lib/access-core";
import { givePresalesOnFirstPm, presalesGivenNote } from "@/lib/project-pm";

// Presales isn't a module of a project — it's its own entity — so
// authorization here is a plain role check, the same shape the top-level
// Project actions already use (app/projects/actions.ts), not the
// requireModuleWrite/ModuleName machinery.
async function requirePresalesWrite(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!canWritePresales(user)) {
    throw new UserError("Only a PM, an Admin or a Super Admin can manage presales opportunities.");
  }
  return user;
}

/**
 * Writes the history row (PresalesStageChange) for a stage, outcome or hold
 * change, inside the same transaction as the change itself. Does nothing
 * when none of the three changed.
 */
async function recordStateChange(tx: Prisma.TransactionClient, presalesProjectId: string, before: DealState | null, after: DealState, userId: string) {
  const row = stateChange(before, after);
  if (row) await tx.presalesStageChange.create({ data: { presalesProjectId, changedById: userId, ...row } });
}

function revalidatePresales(id?: string) {
  revalidatePath("/presales");
  if (id) revalidatePath(`/presales/${id}`);
}

export async function createPresalesProject(formData: FormData) {
  const user = await requirePresalesWrite();

  const name = String(formData.get("name") ?? "").trim();
  if (!name) throw new UserError("Opportunity name is required.");
  const client = String(formData.get("client") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  const estimatedValueRaw = formData.get("estimatedValue");
  const estimatedValue = estimatedValueRaw ? Number(estimatedValueRaw) : null;
  const expectedCloseDate = parseDateInput(String(formData.get("expectedCloseDate") ?? "") || null);
  const stageRaw = String(formData.get("stage") ?? "");
  const stage = stageRaw ? (stageRaw as PresalesStage) : undefined;
  const dealOwnerPersonId = String(formData.get("dealOwnerPersonId") ?? "").trim() || null;
  const pocDone = formData.get("pocDone") === "on";
  const forecastCategoryRaw = String(formData.get("forecastCategory") ?? "");
  const forecastCategory = forecastCategoryRaw ? (forecastCategoryRaw as PresalesForecastCategory) : null;
  const practiceArea = String(formData.get("practiceArea") ?? "").trim() || null;
  const industry = String(formData.get("industry") ?? "").trim() || null;
  const technology = String(formData.get("technology") ?? "").trim() || null;
  const estimatedValueCurrency: PresalesCurrency = String(formData.get("estimatedValueCurrency") ?? "") === "BDT" ? "BDT" : "USD";
  const presaleFolderLink = String(formData.get("presaleFolderLink") ?? "").trim() || null;
  const sourceRaw = String(formData.get("source") ?? "");
  const source = sourceRaw ? (sourceRaw as PresalesSource) : null;
  const startDate = parseDateInput(String(formData.get("startDate") ?? "") || null);
  const salesContact = String(formData.get("salesContact") ?? "").trim() || null;
  const estimatedBy = String(formData.get("estimatedBy") ?? "").trim() || null;
  const leadTypeRaw = String(formData.get("leadType") ?? "");
  const leadType = leadTypeRaw ? (leadTypeRaw as PresalesLeadType) : null;

  // A lead started from a change request or a project (roadmap P2.5): the
  // source is checked again here, so a crafted form can't link a deal to a
  // CR or project this user doesn't run.
  const sourceChangeRequestId = String(formData.get("sourceChangeRequestId") ?? "").trim() || null;
  const sourceProjectIdRaw = String(formData.get("sourceProjectId") ?? "").trim() || null;
  let leadOrigin: { projectId: string; changeRequestId: string | null; label: string } | null = null;
  if (sourceChangeRequestId || sourceProjectIdRaw) {
    const loaded = await loadLeadSource(user, sourceChangeRequestId ? { changeRequestId: sourceChangeRequestId } : { projectId: sourceProjectIdRaw });
    // Created twice (a double click, two tabs): open the deal that exists.
    if (!loaded.ok && loaded.reason === "exists") redirect(`/presales/${loaded.dealId}`);
    if (!loaded.ok) throw new UserError("You can't start a presales lead from that change request or project.");
    const s = loaded.source;
    leadOrigin = { projectId: s.projectId, changeRequestId: s.changeRequestId, label: s.crCode ? `${s.crCode} on ${s.projectName}` : `project ${s.projectName}` };
  }

  const created = await prisma.$transaction(async (tx) => {
    const link = await linkClient(tx, client);
    const deal = await tx.presalesProject.create({
      data: {
        name,
        client: link.client,
        clientId: link.clientId,
        description,
        estimatedValue,
        estimatedValueCurrency,
        expectedCloseDate,
        ...(stage ? { stage } : {}),
        dealOwnerPersonId,
        createdById: user.id,
        pocDone,
        forecastCategory,
        practiceArea,
        industry,
        technology,
        presaleFolderLink,
        source,
        startDate,
        salesContact,
        estimatedBy,
        leadType,
        sourceProjectId: leadOrigin?.projectId ?? null,
        sourceChangeRequestId: leadOrigin?.changeRequestId ?? null,
      },
    });
    await recordStateChange(tx, deal.id, null, deal, user.id);
    return deal;
  });

  // Seed the standard presales playbook (Admin-managed, app/admin/checklist-
  // template) onto every new opportunity, same idea as createProject()
  // seeding a new project's checklist from ChecklistTemplateItem.
  const templateItems = await prisma.presalesChecklistTemplateItem.findMany({ orderBy: { order: "asc" } });
  if (templateItems.length > 0) {
    await prisma.presalesChecklistItem.createMany({
      data: templateItems.map((t) => ({ presalesProjectId: created.id, order: t.order, itemText: t.itemText, isCustom: false })),
    });
  }

  await writeAudit({
    actor: user,
    action: "create",
    entityType: "PresalesProject",
    entityId: created.id,
    summary: `Created presales opportunity "${created.name}"${leadOrigin ? ` from ${leadOrigin.label}` : ""}`,
  });

  revalidatePresales();
  if (leadOrigin) {
    revalidatePath(`/projects/${leadOrigin.projectId}/change-requests`);
    revalidatePath(`/projects/${leadOrigin.projectId}/reports`);
  }
  redirect(`/presales/${created.id}`);
}

export async function updatePresalesProject(
  id: string,
  data: Partial<{
    name: string;
    client: string;
    description: string;
    estimatedValue: number | null;
    expectedCloseDate: string | null;
    stage: PresalesStage;
    dealOwnerPersonId: string | null;
    pocDone: boolean;
    forecastCategory: PresalesForecastCategory | null;
    practiceArea: string;
    industry: string;
    technology: string;
    estimatedValueCurrency: PresalesCurrency;
    presaleFolderLink: string;
    source: PresalesSource | null;
    startDate: string | null;
    salesContact: string;
    estimatedBy: string;
    leadType: PresalesLeadType | null;
    onHold: boolean;
    holdReason: string;
    lostReasonCategory: PresalesLostReason;
  }>
) {
  const user = await requirePresalesWrite();
  const existing = await prisma.presalesProject.findUniqueOrThrow({ where: { id } });
  if (data.lostReasonCategory !== undefined) {
    if (existing.outcome !== "LOST") throw new UserError("Only a Lost opportunity has a lost reason.");
    if (!isLostReason(data.lostReasonCategory)) throw new UserError("Pick one of the listed reasons.");
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.presalesProject.update({
      where: { id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.client !== undefined ? await linkClient(tx, data.client) : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
        ...(data.estimatedValue !== undefined ? { estimatedValue: data.estimatedValue } : {}),
        ...(data.expectedCloseDate !== undefined ? { expectedCloseDate: parseDateInput(data.expectedCloseDate) } : {}),
        ...(data.stage !== undefined ? { stage: data.stage } : {}),
        ...(data.dealOwnerPersonId !== undefined ? { dealOwnerPersonId: data.dealOwnerPersonId } : {}),
        ...(data.pocDone !== undefined ? { pocDone: data.pocDone } : {}),
        ...(data.forecastCategory !== undefined ? { forecastCategory: data.forecastCategory } : {}),
        ...(data.practiceArea !== undefined ? { practiceArea: data.practiceArea || null } : {}),
        ...(data.industry !== undefined ? { industry: data.industry || null } : {}),
        ...(data.technology !== undefined ? { technology: data.technology || null } : {}),
        ...(data.estimatedValueCurrency !== undefined ? { estimatedValueCurrency: data.estimatedValueCurrency } : {}),
        ...(data.presaleFolderLink !== undefined ? { presaleFolderLink: data.presaleFolderLink || null } : {}),
        ...(data.source !== undefined ? { source: data.source } : {}),
        ...(data.startDate !== undefined ? { startDate: parseDateInput(data.startDate) } : {}),
        ...(data.salesContact !== undefined ? { salesContact: data.salesContact || null } : {}),
        ...(data.estimatedBy !== undefined ? { estimatedBy: data.estimatedBy || null } : {}),
        ...(data.leadType !== undefined ? { leadType: data.leadType } : {}),
        ...(data.onHold !== undefined ? { onHold: data.onHold } : {}),
        ...(data.holdReason !== undefined ? { holdReason: data.holdReason || null } : {}),
        ...(data.lostReasonCategory !== undefined ? { lostReasonCategory: data.lostReasonCategory } : {}),
      },
    });
    await recordStateChange(tx, id, existing, updated, user.id);
  });

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Updated presales opportunity "${existing.name}"`,
    diff: { before: existing, changes: data },
  });

  revalidatePresales(id);
}

export async function deletePresalesProject(id: string) {
  const user = await requirePresalesWrite();
  const existing = await prisma.presalesProject.findUniqueOrThrow({ where: { id } });

  await prisma.presalesProject.update({ where: { id }, data: { deletedAt: new Date() } });

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Deleted presales opportunity "${existing.name}"`,
  });

  revalidatePresales();
}

export async function restorePresalesProject(id: string) {
  const user = await requirePresalesWrite();
  const existing = await prisma.presalesProject.findUniqueOrThrow({ where: { id } });

  await prisma.presalesProject.update({ where: { id }, data: { deletedAt: null } });

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Restored presales opportunity "${existing.name}"`,
  });

  revalidatePresales();
}

export async function permanentlyDeletePresalesProject(id: string) {
  const user = await requireUser();
  if (!can(user, "delete.permanent")) {
    throw new UserError("Only a Super Admin can permanently delete a presales opportunity.");
  }

  const existing = await prisma.presalesProject.findUniqueOrThrow({ where: { id } });
  if (!existing.deletedAt) {
    throw new UserError("Only a soft-deleted opportunity can be permanently deleted — delete it first.");
  }

  await prisma.presalesProject.delete({ where: { id } });

  await writeAudit({
    actor: user,
    action: "delete",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Permanently deleted presales opportunity "${existing.name}"`,
  });

  revalidatePresales();
}

export async function markPresalesLost(id: string, lostReason: string, category: PresalesLostReason) {
  const user = await requirePresalesWrite();
  if (!isLostReason(category)) throw new UserError("Pick why it was lost.");
  const existing = await prisma.presalesProject.findUniqueOrThrow({ where: { id } });
  if (existing.outcome !== "OPEN") {
    throw new UserError("Only an open opportunity can be marked Lost.");
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.presalesProject.update({
      where: { id },
      data: { outcome: "LOST", lostReason: lostReason.trim() || null, lostReasonCategory: category, closedAt: new Date() },
    });
    await recordStateChange(tx, id, existing, updated, user.id);
  });

  // The history backfill (migration 20261221120000) matches this summary's
  // wording, as it does the Won and Reopened ones below; keep them.
  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Marked presales opportunity "${existing.name}" as Lost`,
    diff: { lostReasonCategory: LOST_REASON_LABELS[category], lostReason: lostReason.trim() || null },
  });

  revalidatePresales(id);
}

export async function reopenPresalesProject(id: string) {
  const user = await requirePresalesWrite();
  const existing = await prisma.presalesProject.findUniqueOrThrow({ where: { id } });
  if (existing.outcome !== "LOST") {
    throw new UserError("Only a Lost opportunity can be reopened.");
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.presalesProject.update({ where: { id }, data: { outcome: "OPEN", lostReason: null, lostReasonCategory: null, closedAt: null } });
    await recordStateChange(tx, id, existing, updated, user.id);
  });

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Reopened presales opportunity "${existing.name}"`,
  });

  revalidatePresales(id);
}

export async function winPresalesProject(id: string) {
  const user = await requirePresalesWrite();
  const existing = await prisma.presalesProject.findUniqueOrThrow({
    where: { id },
    include: {
      decisions: { orderBy: { order: "asc" } },
      actionItems: { orderBy: { order: "asc" } },
      checklistItems: { orderBy: { order: "asc" } },
    },
  });
  if (existing.outcome !== "OPEN") {
    throw new UserError("Only an open opportunity can be marked Won.");
  }

  // Hand-off: everything the deal already knows starts the project, so the
  // delivery PM doesn't re-type it (Zero-cost plan, Phase 1).
  // The deal owner becomes the project's PM when their account is a PM.
  const dealOwner = existing.dealOwnerPersonId
    ? await prisma.person.findUnique({ where: { id: existing.dealOwnerPersonId }, select: { id: true, user: { select: { id: true, level: true, isActive: true, email: true } } } })
    : null;
  const ownerIsPm = !!dealOwner?.user && canByLevel(dealOwner.user, "projects.pmCandidate") && dealOwner.user.isActive;
  const keyPeople: KeyPeople = ownerIsPm && dealOwner ? { PM: dealOwner.id } : {};
  // Contract value is kept in USD (the projects list and Portfolio sum it as
  // dollars), so a BDT estimate is converted at today's portal rate (Admin →
  // Settings → General). The result is stored, so a later rate change leaves it.
  const contractValue =
    existing.estimatedValueCurrency === "BDT" ? Math.round(((existing.estimatedValue ?? 0) / (await getUsdToBdtRate())) * 100) / 100 : existing.estimatedValue ?? 0;

  const project = await createProject({
    name: existing.name,
    client: existing.client ?? undefined,
    clientId: existing.clientId,
    contractValue,
    startDate: existing.startDate,
    practiceArea: existing.practiceArea,
    technology: existing.technology,
    projectType: guessProjectType(existing.technology, existing.name, existing.description),
    keyPeople,
  });

  if (ownerIsPm && dealOwner?.user) {
    const membership = await prisma.projectMembership.create({ data: { userId: dealOwner.user.id, projectId: project.id, accessRole: "PM", role: "PM" } });
    const presalesGiven = await givePresalesOnFirstPm(prisma, dealOwner.user.id, membership.id);
    await writeAudit({
      actor: user,
      projectId: project.id,
      action: "create",
      entityType: "ProjectMembership",
      entityId: membership.id,
      summary: `Added the deal owner (${dealOwner.user.email}) to the project as PM${presalesGivenNote(presalesGiven)}`,
    });
  }
  // The presales folder is the initiation evidence for "collect RFP, proposal,
  // contract… in the project repository" (QMS Q2). Evidence only — the PM
  // still marks the item done once the repository is complete.
  const folder = normalizeLink(existing.presaleFolderLink);
  if (folder) {
    await prisma.checklistItem.updateMany({ where: { projectId: project.id, type: "PM", qmsRefs: { has: "Q2" }, link: null }, data: { link: folder } });
  }
  // The deal's description seeds the PM Plan's in-scope text.
  if (existing.description?.trim()) {
    await prisma.pMPlan.updateMany({
      where: { projectId: project.id, charterScopeIn: null },
      data: { charterScopeIn: existing.description.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p.trim()).replace(/\n/g, "<br>")}</p>`).join("") },
    });
  }

  // Everything already discussed/decided during the pitch should be sitting
  // there for the delivery PM on day one, not left behind in the presales
  // record.
  if (existing.decisions.length > 0) {
    await prisma.decisionLogItem.createMany({
      data: existing.decisions.map((d) => ({
        projectId: project.id,
        order: d.order,
        date: d.date,
        decision: d.decision,
        rationale: d.rationale,
        decidedBy: d.decidedBy,
        decidedByPersonId: d.decidedByPersonId,
        notes: d.notes,
      })),
    });
  }
  if (existing.actionItems.length > 0) {
    await prisma.actionItem.createMany({
      data: existing.actionItems.map((a) => ({
        projectId: project.id,
        order: a.order,
        description: a.description,
        ownerPersonId: a.ownerPersonId,
        owner: a.owner,
        dueDate: a.dueDate,
        status: a.status,
        notes: a.notes,
      })),
    });
  }
  if (existing.checklistItems.length > 0) {
    // Folded into the PM Checklist as its own "Presales" stage (prepended
    // to PM_STAGES, lib/seed-data.ts) — these count toward the project's
    // overall % complete/RAG like any other checklist item. Negative order
    // values sort them before the template's order 1..51 PM items without
    // colliding with @@unique([projectId, type, order]), which only needs
    // uniqueness, not positivity or contiguity.
    const n = existing.checklistItems.length;
    await prisma.checklistItem.createMany({
      data: existing.checklistItems.map((c, i) => ({
        projectId: project.id,
        type: "PM",
        stage: "Presales",
        order: -(n - i),
        itemText: c.itemText,
        status: c.status,
        plannedDate: c.plannedDate,
        actualDate: c.forecastDate,
        owner: c.owner,
        ownerPersonId: c.ownerPersonId,
        notes: c.notes,
        isCustom: c.isCustom,
      })),
    });
  }

  await prisma.$transaction(async (tx) => {
    const updated = await tx.presalesProject.update({ where: { id }, data: { outcome: "WON", wonProjectId: project.id, closedAt: new Date() } });
    await recordStateChange(tx, id, existing, updated, user.id);
  });

  await writeAudit({
    actor: user,
    action: "update",
    entityType: "PresalesProject",
    entityId: id,
    summary: `Marked presales opportunity "${existing.name}" as Won`,
  });
  await writeAudit({
    actor: user,
    projectId: project.id,
    action: "create",
    entityType: "Project",
    entityId: project.id,
    summary: `Created project "${project.name}" from a won presales opportunity`,
  });

  revalidatePresales(id);
  redirect(`/projects/${project.id}/dashboard`);
}
