import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { HeaderBar } from "@/components/ui/header-bar";
import { NavTabs } from "@/components/ui/nav-tabs";
import { AppShell } from "@/components/layout/app-shell";
import { DecorBackground } from "@/components/ui/decor-background";
import { getProjectContext, isProjectOwner, isProjectPm } from "@/lib/rbac";
import { canViewResourcing } from "@/lib/resourcing-rbac";
import { canViewReports } from "@/lib/report-access";
import { aiAssistantEnabled } from "@/lib/ai-access";
import { CHECKLIST_TYPES, CHECKLIST_TYPE_BY_KEY } from "@/lib/checklist-types";
import { can } from "@/lib/access-core";

type Tab = { href: string; label: string; matchHrefs?: string[] };

export default async function ProjectLayout(props: {
  children: React.ReactNode;
  params: Promise<{ projectId: string }>;
}) {
  const params = await props.params;
  const { children } = props;
  // Independent lookups — run concurrently rather than as two serialized
  // round trips.
  const [project, { user, moduleAccess }] = await Promise.all([
    prisma.project.findUnique({ where: { id: params.projectId }, include: { wonFromPresales: { select: { id: true, name: true } } } }),
    // Coarse gate (404s if this user has no business being in this project
    // at all) plus every module's access level, computed once for nav
    // filtering. Each page still re-checks its own module access
    // independently — this is UX filtering, not the enforcement boundary.
    getProjectContext(params.projectId),
  ]);
  if (!project || project.deletedAt) notFound();

  // A global PM who is only a Member here (staffing plan) isn't this
  // project's PM: Setup needs the PM membership. Team and Activity are for
  // the project's owners, its PMs and Tech Leads (read only for a Tech Lead).
  const isPm = await isProjectPm(user, params.projectId);
  const isOwner = isPm || (await isProjectOwner(user, params.projectId));
  const canSeeTeam = can(user, "projects.oversee") || isOwner;
  const canSeeActivity = can(user, "projects.oversee") || isOwner;
  const canSeeResourcing = canViewResourcing(user);
  // Same ADMIN/TPM/PM scope as canSeeTeam/canSeeActivity above — never
  // CLIENT/LIMITED, who have no access to the opportunity this would link
  // to. PROGRAM_MANAGER is omitted too — it can open projects read-only
  // (computeProjectAccess, lib/rbac-core.ts) but the presales pipeline link
  // stays a deal-team (ADMIN/TPM/PM) affordance.
  const canSeePresalesOrigin = can(user, "projects.oversee") || isPm;

  // Checklist / Risk & CR / Team are each a merge of two modules that used
  // to be separate tabs — visible if EITHER half is; the page itself (via
  // components/ui/sub-nav.tsx) only shows the half(s) the viewer can reach.
  const visibleTabs: Tab[] = [{ href: "/dashboard", label: "Dashboard" }];
  const generalChecklistTypes = CHECKLIST_TYPES;
  if (generalChecklistTypes.some((c) => moduleAccess[c.moduleName] !== "NONE")) {
    visibleTabs.push({
      href: `/checklist/${CHECKLIST_TYPE_BY_KEY.PM.routeSegment}`,
      label: "Checklist",
      matchHrefs: [...generalChecklistTypes.filter((c) => c.key !== "PM").map((c) => `/checklist/${c.routeSegment}`), "/checklist/qms"],
    });
  }
  if (moduleAccess.MILESTONES !== "NONE") visibleTabs.push({ href: "/milestones", label: "Milestones & Payments" });
  if (moduleAccess.RISK_REGISTER !== "NONE" || moduleAccess.CR_LOG !== "NONE") {
    visibleTabs.push({ href: "/risks", label: "Risk & CR", matchHrefs: ["/change-requests"] });
  }
  if (moduleAccess.DEPENDENCIES !== "NONE") visibleTabs.push({ href: "/dependencies", label: "Dependencies" });
  // Delivery is the merge of DELIVERY (Overview/Tasks/Sprints) plus the
  // RELEASE/UAT modules — visible if any one of them is, same "the page
  // itself only shows the sub-tab(s) you can reach" pattern as
  // Checklist/Risk & CR/Team above. The Development checklist lives under
  // Checklist with the others. MILESTONES stays its own tab: client
  // milestones and their payments live only on "Milestones & Payments";
  // Delivery, PM Plan, and the Dashboard just read them.
  if ((["DELIVERY", "RELEASE", "UAT"] as const).some((m) => moduleAccess[m] !== "NONE")) {
    visibleTabs.push({
      href: "/delivery",
      label: "Delivery",
      matchHrefs: ["/delivery/tasks", "/delivery/sprints", "/delivery/retros", "/delivery/code-reviews", "/delivery/releases", "/delivery/uat"],
    });
  }
  if (moduleAccess.PM_PLAN !== "NONE") visibleTabs.push({ href: "/pm-plan", label: "PM Plan" });
  if (moduleAccess.DECISION_LOG !== "NONE" || moduleAccess.ACTION_ITEMS !== "NONE") {
    visibleTabs.push({ href: "/decisions", label: "Decisions" });
  }
  // Status reports (app/projects/[projectId]/reports) — drafts for the PM
  // to send, so not for the client or guests (lib/report-access.ts).
  if (canViewReports(user, isPm)) visibleTabs.push({ href: "/reports", label: "Reports" });
  // The experimental AI assistant's front door: Super Admin and the
  // project's PM, when the server turns it on (lib/ai-access.ts).
  if (aiAssistantEnabled() && isPm) visibleTabs.push({ href: "/ai", label: "AI assistant" });
  if (canSeeTeam || canSeeResourcing) {
    visibleTabs.push({ href: "/team", label: "Team", matchHrefs: ["/resourcing"] });
  }
  // Dates, project type and key people — the people who can
  // change them only (app/projects/[projectId]/setup).
  if (isPm && moduleAccess.PM_CHECKLIST === "WRITE") {
    visibleTabs.push({ href: "/setup", label: "Setup", matchHrefs: ["/setup/integrations"] });
  }

  return (
    <AppShell user={user}>
      <div className="min-h-screen flex flex-col">
        <HeaderBar
          title={project.name}
          subtitle={project.client ?? undefined}
          activityHref={canSeeActivity ? `/projects/${project.id}/activity` : undefined}
          wonFromPresales={canSeePresalesOrigin ? project.wonFromPresales ?? undefined : undefined}
        />
        <NavTabs projectId={project.id} tabs={visibleTabs} />
        {/* Every tab sits on the dashboards' canvas: the pale blue-grey ground
            with the decorative glows behind it. overflow-clip (not hidden)
            so tables' sticky headers keep sticking to the page scroll. */}
        <main className="relative flex-1 overflow-clip bg-[#F3F6FB] print:bg-white">
          <div className="print:hidden">
            <DecorBackground />
          </div>
          <div className="relative p-4 sm:p-6 print:p-0">{children}</div>
        </main>
      </div>
    </AppShell>
  );
}
