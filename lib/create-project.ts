import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { DEFAULT_STAKEHOLDER_ROWS, DEFAULT_COMMS_ROWS, DEFAULT_RACI_ROWS } from "@/lib/seed-data";
import { computePlannedDate, effectiveOwner, isProjectType, profileNaNote, type KeyPeople } from "@/lib/schedule";
import { syncStaffingAccess } from "@/lib/staffing-access";
import { addRolesForProjectType } from "@/lib/staffing";
import { linkClient } from "@/lib/clients";

/**
 * Creates a new project and a fresh instance of all 8 modules: the two
 * checklists (with their fixed milestone tags, read from the Admin-editable
 * ChecklistTemplateItem table — see app/settings/checklist-template), the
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
  /** The deal's client record, on a Won hand-off: kept with the deal's own client text. Otherwise `client` is looked up (lib/clients.ts). */
  clientId?: string | null;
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
  // Found or added before the transaction, which is kept to a few round-trips (see above).
  const client = input.clientId ? { clientId: input.clientId, client: input.client || null } : await linkClient(prisma, input.client);

  return prisma.$transaction(
    async (tx) => {
      const project = await tx.project.create({
        data: {
          name: input.name,
          client: client.client,
          clientId: client.clientId,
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
        ownerPersonId: effectiveOwner(item.ownerRole, keyPeople),
        ...(projectType && item.notApplicableFor.includes(projectType) ? { status: "NOT_APPLICABLE", notes: profileNaNote(projectType) } : {}),
      }));

      await tx.checklistItem.createMany({ data: checklistItems });

      // The staffing plan: a filled row for each role the wizard filled,
      // then an empty row for each other role a project of this type needs.
      const picked = Object.entries(keyPeople).filter((e): e is [string, string] => !!e[1]);
      if (picked.length > 0) {
        const roles = await tx.projectRole.findMany({ where: { key: { in: picked.map(([key]) => key) } }, select: { id: true, key: true, name: true } });
        const byKey = new Map(roles.map((r) => [r.key, r]));
        await tx.projectEngagement.createMany({
          data: picked.flatMap(([key, personId]) => {
            const role = byKey.get(key);
            return role ? [{ projectId: project.id, personId, roleId: role.id, roleOnProject: role.name, startDate, endDate }] : [];
          }),
        });
      }
      await addRolesForProjectType(project.id, projectType, tx);
      // Team member and PM accounts on the plan get the project (lib/staffing-access.ts).
      await syncStaffingAccess(project.id, tx);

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
