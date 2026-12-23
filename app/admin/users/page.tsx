import { redirect } from "next/navigation";
import type { PortalLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { LEVEL_LABELS, SYSTEM_ACTOR_EMAIL, TICK_LABELS } from "@/lib/constants";
import { levelsGivableBy, mayChangeAccount, needsPersonLink, ticksGivableBy } from "@/lib/user-rules";
import { AppShell } from "@/components/layout/app-shell";
import { IconShield, IconIdCard, IconChart, IconUsers, IconUser, IconLayers, IconClock, IconAlertCircle } from "@/components/layout/icons";
import { UsersPageClient } from "./users-page-client";
import type { RoleGroupData } from "./users-directory";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

// One group per portal level (docs/USER_ACCESS_PLAN.md §4). Each group's
// label comes from LEVEL_LABELS so it can never drift from how the level is
// named everywhere else.
const LEVEL_GROUPS: (Omit<RoleGroupData, "users"> & { level: PortalLevel })[] = [
  {
    key: "super-admin",
    level: "SUPER_ADMIN",
    label: LEVEL_LABELS.SUPER_ADMIN,
    description: "Everything: settings, accounts and every project.",
    icon: <IconShield />,
    iconWrapClass: "bg-blue-50 text-blue-600",
    avatarClass: "bg-blue-600",
  },
  {
    key: "admin",
    level: "ADMIN",
    label: LEVEL_LABELS.ADMIN,
    description: "Reads every project and changes it through escalations and audited overrides. Adds people to projects and sets Project user and Guest accounts.",
    icon: <IconIdCard />,
    iconWrapClass: "bg-violet-50 text-violet-600",
    avatarClass: "bg-violet-600",
  },
  {
    key: "management",
    level: "MANAGEMENT",
    label: LEVEL_LABELS.MANAGEMENT,
    description: "Reads every project except Decisions and Action items; changes nothing. No access to Portal accounts.",
    icon: <IconChart />,
    iconWrapClass: "bg-cyan-50 text-cyan-600",
    avatarClass: "bg-cyan-600",
  },
  {
    key: "project-user",
    level: "PROJECT_USER",
    label: LEVEL_LABELS.PROJECT_USER,
    description: "BS23 staff. Works on the projects they're on as PM, Tech Lead, Member or Viewer; the staffing plan adds them as Members.",
    icon: <IconUsers />,
    iconWrapClass: "bg-emerald-50 text-emerald-600",
    avatarClass: "bg-emerald-600",
  },
  {
    key: "guest",
    level: "GUEST",
    label: LEVEL_LABELS.GUEST,
    description: "Outside people, clients included. They only read the areas picked for them on the projects they're added to.",
    icon: <IconLayers />,
    iconWrapClass: "bg-indigo-50 text-indigo-600",
    avatarClass: "bg-indigo-600",
  },
];

function OverviewRow({ icon, iconWrapClass, label, value }: { icon: React.ReactNode; iconWrapClass: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-3">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${iconWrapClass}`}>
        <span className="h-4 w-4 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
      </span>
      <div>
        <div className="text-xs text-slate-500">{label}</div>
        <div className="text-lg font-bold text-slate-900 leading-tight">{value}</div>
      </div>
    </div>
  );
}

export default async function AdminUsersPage() {
  const currentUser = await requireUser();
  // A Super Admin changes everything; an Admin creates and sets Project user
  // and Guest accounts; a PM reads. Management and everyone else have no access.
  if (!can(currentUser, "users.view")) redirect("/projects");
  const canEdit = can(currentUser, "users.manage");
  const levels = can(currentUser, "users.assign") ? levelsGivableBy(currentUser.level) : [];
  const givableTicks = can(currentUser, "users.assign") ? ticksGivableBy(currentUser.level) : [];

  // The automation's own account (lib/system-actor.ts) is hidden: it can't log in or be edited.
  const users = await prisma.user.findMany({ where: { email: { not: SYSTEM_ACTOR_EMAIL } }, orderBy: { createdAt: "asc" }, include: { person: true } });

  // Bulk-computed for the Archived tab's "can this be deleted?" note — three
  // groupBy queries regardless of how many inactive users there are, rather
  // than the per-user getDeletionEligibility() the delete-confirmation panel
  // uses (fine for one user on demand, but N x 3 queries for a whole list).
  const inactiveIds = canEdit ? users.filter((u) => !u.isActive).map((u) => u.id) : [];
  const deletionBlockedById = new Map<string, { auditLogCount: number; presalesProjectCount: number }>();
  if (inactiveIds.length > 0) {
    const [auditCounts, presalesCounts] = await Promise.all([
      prisma.auditLog.groupBy({ by: ["actorId"], where: { actorId: { in: inactiveIds } }, _count: { _all: true } }),
      prisma.presalesProject.groupBy({ by: ["createdById"], where: { createdById: { in: inactiveIds } }, _count: { _all: true } }),
    ]);
    for (const id of inactiveIds) deletionBlockedById.set(id, { auditLogCount: 0, presalesProjectCount: 0 });
    for (const row of auditCounts) deletionBlockedById.get(row.actorId)!.auditLogCount = row._count._all;
    for (const row of presalesCounts) deletionBlockedById.get(row.createdById)!.presalesProjectCount = row._count._all;
  }

  const groups: RoleGroupData[] = LEVEL_GROUPS.map(({ level, ...g }) => ({
    ...g,
    users: users
      .filter((u) => u.level === level)
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        level: u.level,
        presalesAccess: u.presalesAccess,
        viewAllProjects: u.viewAllProjects,
        seesMoney: u.seesMoney,
        canChange: levels.length > 0 && mayChangeAccount(currentUser, u),
        isActive: u.isActive,
        personName: u.person?.name ?? null,
        deletionBlocked: deletionBlockedById.get(u.id) ?? null,
      })),
  }));

  const totalUsers = users.length;
  const activeUsers = users.filter((u) => u.isActive).length;
  const inactiveUsers = totalUsers - activeUsers;
  // Staff only — clients and guests don't need a People record.
  const unlinkedUsers = users.filter((u) => u.isActive && !u.person && needsPersonLink(u.level)).length;

  const sidebar = (
    <>
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Overview</h3>
        <OverviewRow icon={<IconUsers />} iconWrapClass="bg-blue-50 text-blue-600" label="Total accounts" value={totalUsers} />
        <OverviewRow icon={<IconUser />} iconWrapClass="bg-emerald-50 text-emerald-600" label="Active" value={activeUsers} />
        <OverviewRow icon={<IconClock />} iconWrapClass="bg-slate-100 text-slate-500" label="Archived" value={inactiveUsers} />
        <OverviewRow icon={<IconAlertCircle />} iconWrapClass="bg-amber-50 text-amber-600" label="Staff not in People" value={unlinkedUsers} />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Levels</h3>
        {LEVEL_GROUPS.map((g) => (
          <div key={g.key} className="flex items-start gap-2.5">
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${g.iconWrapClass}`}>
              <span className="h-3.5 w-3.5 [&>svg]:h-3.5 [&>svg]:w-3.5">{g.icon}</span>
            </span>
            <div>
              <div className="text-xs font-semibold text-slate-800">{g.label}</div>
              <div className="text-xs text-slate-500">{g.description}</div>
            </div>
          </div>
        ))}
        <div className="border-t border-slate-100 pt-3 text-xs text-slate-500 space-y-1">
          <p>
            <span className="font-semibold text-slate-700">{TICK_LABELS.presalesAccess}</span>: add and work presales deals and clients. Given
            automatically with someone&apos;s first PM project.
          </p>
          <p>
            <span className="font-semibold text-slate-700">{TICK_LABELS.viewAllProjects}</span>: a Project user reads every project, without money
            unless they also see money.
          </p>
          <p>
            <span className="font-semibold text-slate-700">{TICK_LABELS.seesMoney}</span>: contract values, payments, rates and deal values on
            everything they can see. Admin and Management start with it; only a Super Admin gives or takes it away. A PM always sees their own
            project&apos;s money.
          </p>
        </div>
      </div>
    </>
  );

  return (
    <AppShell user={currentUser}>
      <UsersPageClient groups={groups} currentUserId={currentUser.id} sidebar={sidebar} canEdit={canEdit} levels={levels} givableTicks={givableTicks} />
    </AppShell>
  );
}
