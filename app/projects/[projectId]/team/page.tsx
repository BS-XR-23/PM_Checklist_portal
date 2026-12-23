import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { isProjectOwner, isProjectPm, requireUser, requireProjectAccess } from "@/lib/rbac";
import { canViewResourcing } from "@/lib/resourcing-rbac";
import { SubNav } from "@/components/ui/sub-nav";
import { PageGuide } from "@/components/ui/page-guide";
import { IconUsers } from "@/components/layout/icons";
import { ACCESS_ROLE_LABELS, SYSTEM_ACTOR_EMAIL } from "@/lib/constants";
import { ALL_ACCESS_ROLES } from "@/lib/user-rules";
import { AddMemberForm } from "./add-member-form";
import { MemberCard } from "./member-card";
import { can } from "@/lib/access-core";

export default async function TeamPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const user = await requireUser();
  await requireProjectAccess(params.projectId);

  // Super Admin and Admin edit; Management and the project's owners (its PMs
  // and Tech Leads) can see who has access.
  const isPm = await isProjectPm(user, params.projectId);
  if (!can(user, "projects.viewTeam") && !isPm && !(await isProjectOwner(user, params.projectId))) {
    // 404 like every other RBAC denial (existence isn't revealed) — a throw
    // here surfaced as a 500 for Guest/Management.
    notFound();
  }
  const canEdit = can(user, "projects.assignPeople");

  const subNavOptions = [
    { href: "/team", label: "Portal access" },
    ...(canViewResourcing(user) ? [{ href: "/resourcing", label: "Staffing plan" }] : []),
  ];

  const memberships = await prisma.projectMembership.findMany({
    where: { projectId: params.projectId },
    include: { user: true, permissions: true },
    orderBy: { createdAt: "asc" },
  });
  // The accounts that can still be given access: active Project users and
  // Guests (Super Admin, Admin and Management already see every project), not
  // already on this project. Only what the picker shows goes to the browser.
  const addableAccounts = canEdit
    ? await prisma.user.findMany({
        where: {
          isActive: true,
          level: { in: ["PROJECT_USER", "GUEST"] },
          email: { not: SYSTEM_ACTOR_EMAIL },
          id: { notIn: memberships.map((m) => m.userId) },
        },
        orderBy: { name: "asc" },
        select: { id: true, name: true, email: true, level: true },
      })
    : [];

  const counts = ALL_ACCESS_ROLES.map((r) => ({ r, n: memberships.filter((m) => m.accessRole === r).length }))
    .filter((c) => c.n > 0)
    .map((c) => `${c.n} ${ACCESS_ROLE_LABELS[c.r]}${c.n > 1 ? "s" : ""}`);

  return (
    <div className="space-y-6">
      <SubNav projectId={params.projectId} options={subNavOptions} />
      <div>
        <h2 className="text-base font-semibold text-slate-900">Who can open this project</h2>
        <p className="text-sm text-slate-500">
          Portal accounts given access to this project, and which areas each one sees. Super Admin, Admin and Management already see every
          project and don&apos;t need to be added here. Project users on the staffing plan get access from it automatically, as Members.
          {memberships.length > 0 && <span className="text-slate-700"> {memberships.length} added: {counts.join(", ")}.</span>}
        </p>
      </div>

      {(canEdit || isPm) && (
        <PageGuide
          id="team-access"
          title="How access works"
          points={[
            <>A <strong>PM</strong> sees and edits every area except the Budget Tracker — there&apos;s nothing to set per area. Someone&apos;s first PM project also gives them Presales &amp; clients.</>,
            <>A <strong>Tech Lead</strong>, <strong>Member</strong> or <strong>Viewer</strong> is set per area: <strong>No Access</strong> hides it, <strong>Read Limited</strong> shows it without sensitive detail (rates and costs, internal notes), <strong>Read Full</strong> shows everything read-only, <strong>Write</strong> allows editing. A Viewer never gets Write: Guests are always Viewers and only read.</>,
            <>A <strong>Tech Lead</strong> starts writing delivery, the technical checklists, releases, UAT, dependencies, risks and action items, and reading the rest without money. Tech Leads also see this tab and Activity.</>,
            <>A Project user on the <strong>staffing plan</strong> gets access from it as a Member: read-only on the dashboard, delivery, checklists, risks, releases and UAT, and editing on the checklists their roles own. It ends with their dates there. The project&apos;s PM can change a Member&apos;s areas; <strong>Reset</strong> goes back to what their roles give.</>,
            <>A new Viewer starts locked down (Standard Client) or at Read Limited everywhere, picked when they&apos;re added. Changing someone&apos;s role restarts their areas from the new role&apos;s defaults. Use a preset to set every area at once, then adjust single areas.</>,
          ]}
        />
      )}

      {canEdit && <AddMemberForm projectId={params.projectId} accounts={addableAccounts} />}

      {memberships.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <IconUsers className="mx-auto h-8 w-8 text-slate-300 mb-2" />
          <p className="text-sm text-slate-400">No one has been assigned to this project yet.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {memberships.map((m) => (
            <MemberCard
              key={m.id}
              projectId={params.projectId}
              canEdit={canEdit}
              canTune={canEdit || (isPm && m.accessRole === "MEMBER")}
              membership={{
                id: m.id,
                accessRole: m.accessRole,
                userLevel: m.user.level,
                userName: m.user.name,
                userEmail: m.user.email,
                viaStaffing: m.viaStaffing,
                accessCustomized: m.accessCustomized,
                statusReportCopy: m.statusReportCopy,
                permissions: m.permissions.map((p) => ({ module: p.module, access: p.access })),
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
