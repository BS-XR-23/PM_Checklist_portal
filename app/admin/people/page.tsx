import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { SYSTEM_ACTOR_EMAIL } from "@/lib/constants";
import { canManagePersonRegistry, canViewPersonRegistry } from "@/lib/resourcing-rbac";
import { isCurrentlyActive } from "@/lib/overload";
import { suggestUserForPerson } from "@/lib/user-rules";
import { AppShell } from "@/components/layout/app-shell";
import { IconUsers, IconUserCheck, IconFolder, IconBadge, IconAlertCircle } from "@/components/layout/icons";
import { StatTile } from "@/components/ui/stat-tile";
import { SectionHeader } from "@/components/ui/section-header";
import { CreatePersonForm } from "./create-person-form";
import { loadSavedViews } from "@/lib/saved-views";
import { PeopleDirectory } from "./people-directory";
import { ImportPeopleButton } from "./import-people-button";
import { CreateCompetencyForm } from "./create-competency-form";
import { CompetencyRow } from "./competency-row";

export const dynamic = "force-dynamic";

function toSuggestion(s: ReturnType<typeof suggestUserForPerson<{ id: string; name: string; email: string }>>) {
  return s ? { userId: s.user.id, label: `${s.user.name} (${s.user.email})`, by: s.by } : null;
}

export default async function AdminPeoplePage(props: { searchParams: Promise<{ q?: string | string[] }> }) {
  const searchParams = await props.searchParams;
  const currentUser = await requireUser();
  const initialSearch = typeof searchParams.q === "string" ? searchParams.q.slice(0, 200) : "";
  if (!canViewPersonRegistry(currentUser.role)) redirect("/projects");
  // Admin (TPM), Management (Program Manager), and PM can view this
  // registry read-only — rate/competency numbers hidden — but only Super
  // Admin can actually edit it.
  const canEdit = canManagePersonRegistry(currentUser.role);

  // Open work that only reaches its owner through a portal account (the daily
  // email and My Work): the same items the daily digest looks at.
  const activeProject = { status: "ACTIVE" as const, deletedAt: null };
  const [people, users, competencies, openChecklist, openActions, views] = await Promise.all([
    prisma.person.findMany({
      orderBy: { name: "asc" },
      include: {
        // Only what the page shows — never the whole User row: it carries
        // the password hash, and everything here is sent to the browser.
        user: { select: { id: true, name: true, email: true } },
        engagements: { include: { project: { select: { name: true } }, role: { select: { name: true } } } },
        _count: {
          select: {
            sprintAllocations: true,
            engagements: true,
            checklistOwners: true,
            riskOwners: true,
            actionItemOwner: true,
            wbsTasks: true,
            milestoneOwner: true,
          },
        },
      },
    }),
    prisma.user.findMany({ where: { email: { not: SYSTEM_ACTOR_EMAIL } }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, isActive: true } }),
    prisma.competency.findMany({ orderBy: { level: "asc" }, include: { _count: { select: { people: true } } } }),
    prisma.checklistItem.groupBy({
      by: ["ownerPersonId"],
      where: { ownerPersonId: { not: null }, isRecurring: false, status: { notIn: ["COMPLETED", "NOT_APPLICABLE"] }, project: activeProject },
      _count: { _all: true },
    }),
    prisma.actionItem.groupBy({
      by: ["ownerPersonId"],
      where: { ownerPersonId: { not: null }, status: { not: "Done" }, project: activeProject },
      _count: { _all: true },
    }),
    loadSavedViews(currentUser.id, "people"),
  ]);
  const openOwnedByPerson = new Map<string, number>();
  for (const row of [...openChecklist, ...openActions]) {
    if (row.ownerPersonId) openOwnedByPerson.set(row.ownerPersonId, (openOwnedByPerson.get(row.ownerPersonId) ?? 0) + row._count._all);
  }

  const linkedUserIds = new Set(people.filter((p) => p.userId).map((p) => p.userId as string));
  const linkableUsers = users.filter((u) => !linkedUserIds.has(u.id)).map(({ id, name, email }) => ({ id, name, email }));
  // Multipliers are Super Admin-only: strip the numbers here, not just in
  // the UI, since the rows are serialized to the browser.
  const visibleCompetencies = competencies.map((c) => ({ id: c.id, level: c.level, multiplier: canEdit ? c.multiplier : null, peopleCount: c._count.people }));
  const competencyOptions = competencies.map((c) => ({ id: c.id, level: c.level }));
  const activeUnlinkedUsers = users.filter((u) => u.isActive && !linkedUserIds.has(u.id));

  const rows = people.map((p) => {
    const active = p.engagements.filter((e) => isCurrentlyActive(e));
    // The dropdown offers every currently-unlinked account, plus this
    // person's own current link (which isn't in `linkableUsers` — it's
    // already linked, just to this row) so re-selecting "itself" works.
    const rowLinkableUsers = p.user ? [...linkableUsers, { id: p.user.id, name: p.user.name, email: p.user.email }] : linkableUsers;
    return {
      id: p.id,
      name: p.name,
      title: p.title,
      email: p.email,
      phone: p.phone,
      linkedUserId: p.userId,
      openOwnedItems: openOwnedByPerson.get(p.id) ?? 0,
      linkableUsers: rowLinkableUsers,
      competencyId: p.competencyId,
      // Structured, not pre-joined into a string — PersonRow renders each as
      // its own badge, one per line: someone staffed across several projects
      // was producing an unbroken line that forced the table wider than the
      // viewport.
      engagements: active.map((e) => ({ projectName: e.project.name, roleOnProject: e.role?.name ?? e.roleOnProject })),
      // A likely portal account for an unlinked person (same email, else the
      // only same-name account) — offered as a one-click link, never applied
      // on its own.
      suggestion: canEdit && !p.userId ? toSuggestion(suggestUserForPerson(p, activeUnlinkedUsers)) : null,
      deleteImpact: {
        sprintAllocations: p._count.sprintAllocations,
        engagements: p._count.engagements,
        ownedItems: p._count.checklistOwners + p._count.riskOwners + p._count.actionItemOwner + p._count.wbsTasks + p._count.milestoneOwner,
      },
    };
  });

  const totalPeople = people.length;
  const onProject = rows.filter((r) => r.engagements.length > 0).length;
  const linkedAccountCount = linkedUserIds.size;
  const ownersWithoutAccount = rows.filter((r) => !r.linkedUserId && r.openOwnedItems > 0).length;

  const statCards = (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      <StatTile icon={<IconUsers />} iconWrapClass="bg-blue-50 text-blue-600" label="Total People" value={String(totalPeople)} subtitle="All team members" />
      <StatTile
        icon={<IconUserCheck />}
        iconWrapClass="bg-emerald-50 text-emerald-600"
        label="On Project"
        value={String(onProject)}
        subtitle="Currently engaged"
      />
      <StatTile
        icon={<IconFolder />}
        iconWrapClass="bg-violet-50 text-violet-600"
        label="Has an account"
        value={String(linkedAccountCount)}
        subtitle="Can sign in to the portal"
      />
      <StatTile
        icon={<IconAlertCircle />}
        iconWrapClass={ownersWithoutAccount > 0 ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-400"}
        label="Own work, no account"
        value={String(ownersWithoutAccount)}
        subtitle="Get no reminder emails"
      />
    </div>
  );

  const sidebarBottom = (
    <>
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <SectionHeader icon={<IconBadge />} iconWrapClass="bg-violet-50 text-violet-600" title="Competencies" className="" />
        <p className="text-xs text-slate-500">
          Velocity/capacity multipliers used in Sprint Summary.{!canEdit && " Only Super Admin can see the actual multipliers."}
        </p>
        {canEdit && <CreateCompetencyForm />}
        <div className="rounded-lg border border-slate-100 overflow-hidden">
          <table className="w-full text-xs table-fixed">
            <thead>
              <tr className="text-left font-semibold text-slate-500 bg-slate-50">
                <th className="px-3 py-2">Level</th>
                <th className="px-3 py-2 w-20 whitespace-nowrap">Multiplier</th>
                {canEdit && <th className="px-3 py-2 w-6" />}
              </tr>
            </thead>
            <tbody>
              {visibleCompetencies.map((c) => (
                <CompetencyRow key={c.id} competency={c} canEdit={canEdit} />
              ))}
            </tbody>
          </table>
          {competencies.length === 0 && <p className="text-xs text-slate-400 p-3">No competencies set yet.</p>}
        </div>
      </div>
    </>
  );

  return (
    <AppShell user={currentUser}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">People</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {canEdit
              ? "Everyone designated to work on projects. Only people here can hold a project role or own checklist, risk and action items. They don't need a portal account."
              : "Everyone designated to work on projects. Only people here can hold a project role or own items. Rate and competency figures are visible to Super Admin only."}
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2.5">
            <ImportPeopleButton />
            <a
              href="#add-person"
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 text-white text-sm font-medium px-4 py-2 hover:bg-slate-800"
            >
              + Add Person
            </a>
          </div>
        )}
      </header>
      <main className="p-4 sm:p-6">
        <PeopleDirectory
          // Keyed by ?q=, so a second result from the global search refilters the open page.
          key={initialSearch}
          initialSearch={initialSearch}
          views={views}
          statCards={statCards}
          addPersonForm={canEdit ? <CreatePersonForm linkableUsers={linkableUsers} competencies={competencyOptions} /> : null}
          rows={rows}
          competencies={competencyOptions}
          sidebarBottom={sidebarBottom}
          canEdit={canEdit}
        />
      </main>
    </AppShell>
  );
}
