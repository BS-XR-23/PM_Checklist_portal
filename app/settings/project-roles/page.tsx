import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { listProjectRoles } from "@/lib/staffing";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from "@/lib/schedule";
import { ProjectRolesClient, type RoleRow } from "./roles-client";
import { SettingsSection } from "../settings-section";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/** The roles a project can need (Settings → Project roles). Super Admin only. */
export default async function ProjectRolesPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) redirect("/settings");

  const [roles, templateOwners, staffed] = await Promise.all([
    listProjectRoles({ includeRetired: true }),
    prisma.checklistTemplateItem.groupBy({ by: ["ownerRole"], where: { ownerRole: { not: null } }, _count: { _all: true } }),
    prisma.projectEngagement.groupBy({ by: ["roleId"], where: { roleId: { not: null }, project: { deletedAt: null, status: "ACTIVE" } }, _count: { _all: true } }),
  ]);
  const ownsByKey = new Map(templateOwners.map((g) => [g.ownerRole as string, g._count._all]));
  const rowsByRole = new Map(staffed.map((g) => [g.roleId as string, g._count._all]));

  const rows: RoleRow[] = roles.map((r) => ({
    id: r.id,
    key: r.key,
    name: r.name,
    projectTypes: r.projectTypes,
    isActive: r.isActive,
    templateItems: ownsByKey.get(r.key) ?? 0,
    activeProjectRows: rowsByRole.get(r.id) ?? 0,
  }));

  return (
    <SettingsSection
      title="Project roles"
      description={
        <p>
          The roles a project can need, such as Delivery Manager, Lead Web or QA Lead. Each project&apos;s staffing plan says who fills them.
          A new project starts with the roles ticked for its type. Checklist template items name the role that owns them (Checklist
          Template tab); a role nobody fills on a project hands its items to the Project Manager.
        </p>
      }
    >
      <ProjectRolesClient rows={rows} projectTypes={PROJECT_TYPES.map((t) => ({ key: t, label: PROJECT_TYPE_LABELS[t] }))} />
    </SettingsSection>
  );
}
