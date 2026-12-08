import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { DEFAULT_STAKEHOLDER_ROWS, DEFAULT_COMMS_ROWS, DEFAULT_RACI_ROWS } from "@/lib/seed-data";
import { OWNER_ROLE_LABELS, computePlannedDate, isOwnerRole, isProjectType, profileNaNote, rolesByPerson, type KeyPeople } from "@/lib/schedule";

/**
 * Creates a new project and a fresh instance of all 8 modules: the two
 * checklists (with their fixed milestone tags, read from the Admin-editable
 * ChecklistTemplateItem table — see app/admin/checklist-template), the
 * milestone/payment rows derived from them, and a PM Plan pre-populated with
 * the template's default stakeholder/comms/RACI rows. Risk Register, CR Log,
 * and Budget Tracker start empty since the spreadsheet has no default rows
 * for those.
 *
 * IDs are pre-generated and every table is written with a single `createMany`
 * call (instead of one `create()` per row) so the whole thing is ~8 database
 * round-trips instead of ~90 — this matters over a pooled connection to a
 * remote DB (e.g. Supabase), where an interactive transaction that holds the
 * connection open across dozens of sequential round-trips is prone to being
 * recycled mid-transaction ("Transaction not found").
 */
export async function createProject(input: {
  name: string;
  client?: string;
  contractValue?: number;
  // Set-up wizard (lib/schedule.ts): with dates and key people, every
  // checklist item gets its planned date and owner at creation; the project
  // type marks items that don't apply as N/A.
  startDate?: Date | null;
  endDate?: Date | null;
  projectType?: string | null;
  practiceArea?: string | null;
  technology?: string | null;
  keyPeople?: KeyPeople;
}) {
  const startDate = input.startDate ?? null;
  const endDate = input.endDate ?? null;
  const projectType = isProjectType(input.projectType) ? input.projectType : null;
  const keyPeople = input.keyPeople ?? {};
  // Read-only reference data — fetched once, outside the transaction, so a
  // template edit can never hold up (or race inside) project creation.
  const templateItems = await prisma.checklistTemplateItem.findMany({ orderBy: [{ type: "asc" }, { order: "asc" }] });

  return prisma.$transaction(
    async (tx) => {
      const project = await tx.project.create({
        data: {
          name: input.name,
          client: input.client || null,
          contractValue: input.contractValue ?? 0,
          startDate,
          endDate,
          projectType,
          practiceArea: input.practiceArea || null,
          technology: input.technology || null,
        },
      });

      const checklistItems = templateItems.map((item) => ({
        id: randomUUID(),
        projectId: project.id,
        type: item.type,
        order: item.order,
        stage: item.stage,
        itemText: item.itemText,
        isRecurring: item.isRecurring,
        qmsRefs: item.qmsRefs,
        dueAnchor: item.dueAnchor,
        dueOffsetDays: item.dueOffsetDays,
        ownerRole: item.ownerRole,
        notApplicableFor: item.notApplicableFor,
        plannedDate: item.isRecurring ? null : computePlannedDate(item, startDate, endDate),
        ownerPersonId: isOwnerRole(item.ownerRole) ? keyPeople[item.ownerRole] ?? null : null,
        ...(projectType && item.notApplicableFor.includes(projectType) ? { status: "NOT_APPLICABLE", notes: profileNaNote(projectType) } : {}),
      }));

      await tx.checklistItem.createMany({ data: checklistItems });

      // Key people join the project's Engagement list (one row per person,
      // listing every role they hold) so they can be picked as assignees.
      const people = Array.from(rolesByPerson(keyPeople).entries());
      if (people.length > 0) {
        await tx.projectEngagement.createMany({
          data: people.map(([personId, roles]) => ({
            projectId: project.id,
            personId,
            roleOnProject: roles.map((r) => OWNER_ROLE_LABELS[r]).join(" / "),
            keyRoles: roles,
            startDate,
            endDate,
          })),
        });
      }

      const pmPlanId = randomUUID();
      await tx.pMPlan.create({ data: { id: pmPlanId, projectId: project.id } });

      await tx.stakeholderRow.createMany({
        data: DEFAULT_STAKEHOLDER_ROWS.map((row, i) => ({ ...row, pmPlanId, order: i })),
      });
      await tx.commsRow.createMany({
        data: DEFAULT_COMMS_ROWS.map((row, i) => ({ ...row, pmPlanId, order: i })),
      });
      await tx.raciRow.createMany({
        data: DEFAULT_RACI_ROWS.map((row, i) => ({ ...row, pmPlanId, order: i })),
      });

      return project;
    },
    { timeout: 20000 }
  );
}
