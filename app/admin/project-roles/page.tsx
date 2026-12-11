import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { listProjectRoles } from "@/lib/staffing";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from "@/lib/schedule";
import { AppShell } from "@/components/layout/app-shell";
import { ProjectRolesClient, type RoleRow } from "./roles-client";

export const dynamic = "force-dynamic";

/** The roles a project can need (Admin → Project roles). Super Admin only. */
export default async function ProjectRolesPage() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/projects");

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
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4">
        <h1 className="text-xl font-bold text-slate-900">Project roles</h1>
        <p className="text-sm text-slate-500 mt-0.5 max-w-3xl">
          The roles a project can need, such as Delivery Manager, Lead Web or QA Lead. Each project&apos;s staffing plan says who fills them.
          A new project starts with the roles ticked for its type. Checklist template items name the role that owns them (Admin → Checklist
          Template); a role nobody fills on a project hands its items to the Project Manager.
        </p>
      </header>
      <main className="max-w-5xl mx-auto p-4 sm:p-6">
        <ProjectRolesClient rows={rows} projectTypes={PROJECT_TYPES.map((t) => ({ key: t, label: PROJECT_TYPE_LABELS[t] }))} />
      </main>
    </AppShell>
  );
}
