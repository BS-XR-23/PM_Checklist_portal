import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { ROLE_LABELS, SYSTEM_ACTOR_EMAIL } from "@/lib/constants";
import { needsPersonLink } from "@/lib/user-rules";
import { AppShell } from "@/components/layout/app-shell";
import { IconShield, IconIdCard, IconChart, IconUsers, IconUser, IconLayers, IconClock, IconAlertCircle } from "@/components/layout/icons";
import { UsersPageClient } from "./users-page-client";
import type { RoleGroupData } from "./users-directory";

export const dynamic = "force-dynamic";

// One group per role now (TPM/Admin and PROGRAM_MANAGER/Management used to
// share a "Program Management" bucket, but they're meaningfully different
// roles now — TPM gets read-only Users/People access and full delivery
// read, Management gets project drill-down but no Users access at all —
// so a shared section would misrepresent both). Each group's label comes
// straight from ROLE_LABELS so it can never drift out of sync with how the
// role is named everywhere else.
const ROLE_GROUPS: Omit<RoleGroupData, "users">[] = [
  {
    key: "super-admin",
    label: ROLE_LABELS.ADMIN,
    description: "Full system access and configuration.",
    icon: <IconShield />,
    iconWrapClass: "bg-blue-50 text-blue-600",
    avatarClass: "bg-blue-600",
  },
  {
    key: "admin",
    label: ROLE_LABELS.TPM,
    description: "Read-only across every project's delivery modules; writes only escalations (a flag on risks and action items) and audited Overrides.",
    icon: <IconIdCard />,
    iconWrapClass: "bg-violet-50 text-violet-600",
    avatarClass: "bg-violet-600",
  },
  {
    key: "management",
    label: ROLE_LABELS.PROGRAM_MANAGER,
    description: "Read-only drill-down into every project (excluding Decisions/Action Items); no access to Portal accounts.",
    icon: <IconChart />,
    iconWrapClass: "bg-cyan-50 text-cyan-600",
    avatarClass: "bg-cyan-600",
  },
  {
    key: "pm",
    label: ROLE_LABELS.PM,
    description: "Can manage assigned projects and team.",
    icon: <IconUsers />,
    iconWrapClass: "bg-emerald-50 text-emerald-600",
    avatarClass: "bg-emerald-600",
  },
  {
    key: "team-member",
    label: ROLE_LABELS.TEAM_MEMBER,
    description: "BS23 staff who aren't PMs. Gets the projects they're on the staffing plan of: read-only, editing the checklists their roles own.",
    icon: <IconUser />,
    iconWrapClass: "bg-sky-50 text-sky-600",
    avatarClass: "bg-sky-600",
  },
  {
    key: "client",
    label: ROLE_LABELS.CLIENT,
    description: "Limited access to assigned projects.",
    icon: <IconUser />,
    iconWrapClass: "bg-amber-50 text-amber-600",
    avatarClass: "bg-amber-600",
  },
  {
    key: "guest",
    label: ROLE_LABELS.LIMITED,
    description: "Outside people. Read-limited by default on projects they're added to by hand; the staffing plan never gives a Guest access.",
    icon: <IconLayers />,
    iconWrapClass: "bg-indigo-50 text-indigo-600",
    avatarClass: "bg-indigo-600",
  },
];

const ROLES_BY_GROUP_KEY: Record<string, Role[]> = {
  "super-admin": ["ADMIN"],
  admin: ["TPM"],
  management: ["PROGRAM_MANAGER"],
  pm: ["PM"],
  "team-member": ["TEAM_MEMBER"],
  client: ["CLIENT"],
  guest: ["LIMITED"],
};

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
  // Super Admin edits; Admin (TPM) and PM see the same directory read-only —
  // Management (PROGRAM_MANAGER) and everyone else still has no access here.
  if (currentUser.role !== "ADMIN" && currentUser.role !== "TPM" && currentUser.role !== "PM") redirect("/projects");
  const canEdit = currentUser.role === "ADMIN";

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

  const groups: RoleGroupData[] = ROLE_GROUPS.map((g) => ({
    ...g,
    users: users
      .filter((u) => ROLES_BY_GROUP_KEY[g.key].includes(u.role))
      .map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        personName: u.person?.name ?? null,
        deletionBlocked: deletionBlockedById.get(u.id) ?? null,
      })),
  }));

  const totalUsers = users.length;
  const activeUsers = users.filter((u) => u.isActive).length;
  const inactiveUsers = totalUsers - activeUsers;
  // Staff only — clients and guests don't need a People record.
  const unlinkedUsers = users.filter((u) => u.isActive && !u.person && needsPersonLink(u.role)).length;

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
        <h3 className="text-sm font-semibold text-slate-900">Role Guide</h3>
        {ROLE_GROUPS.map((g) => (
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
      </div>
    </>
  );

  return (
    <AppShell user={currentUser}>
      <UsersPageClient groups={groups} currentUserId={currentUser.id} sidebar={sidebar} canEdit={canEdit} />
    </AppShell>
  );
}
