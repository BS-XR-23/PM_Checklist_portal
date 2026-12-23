import "server-only";
import { prisma } from "@/lib/prisma";
import { escapeHtml } from "@/lib/email-templates";
import { milestoneDueDate } from "@/lib/milestones";
import { OWNER_ROLES, OWNER_ROLE_LABELS, isOwnerRole, type OwnerRole } from "@/lib/schedule";
import { roleHolders } from "@/lib/staffing-core";
import type { PmPlanScalarField } from "@/lib/pm-plan-rules";
import { UserError } from "@/lib/user-error";

// PM Plan auto-fill (PM Plan → "Auto-fill from project data"). Fills only
// what's empty — never a field or table someone has written in — from the
// project's own data (team, dates, milestones, sprints, contract value) and
// BS23's standard delivery text, adjusted for the project type. The PM then
// edits it like anything else.

const RESPONSIBILITY: Record<OwnerRole, string> = {
  PM: "Planning, client communication, risks, reporting and invoicing",
  TECH_LEAD: "Technical approach, architecture, code quality and technical handover",
  QA_LEAD: "Test plan, test execution, defects and UAT support",
  DEVOPS: "Environments, CI/CD, security scans, releases and monitoring",
  CREATIVE_LEAD: "Creative direction, 3D, UX and on-headset validation",
};

// Default PM Plan stakeholder rows (lib/seed-data.ts) and the key role each one is.
const STAKEHOLDER_ROLE: Record<string, OwnerRole> = {
  "Project Manager": "PM",
  "Development Team": "TECH_LEAD",
  "QA Team": "QA_LEAD",
  "Operations / DevOps": "DEVOPS",
};

const fmtDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ul = (items: string[]) => `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>`;

function devices(projectType: string | null): string {
  if (projectType === "VR" || projectType === "AR") return "the target headsets and devices";
  if (projectType === "WEBXR") return "the supported browsers and headsets";
  if (projectType === "NON_XR") return "the supported browsers and devices";
  return "the target devices";
}

function sprintCadence(sprints: { startDate: Date; endDate: Date }[]): string {
  const lengths = sprints.map((s) => Math.round((s.endDate.getTime() - s.startDate.getTime()) / 86_400_000) + 1).filter((n) => n > 0).sort((a, b) => a - b);
  if (lengths.length === 0) return "2-week sprints";
  const median = lengths[Math.floor(lengths.length / 2)];
  const weeks = Math.max(1, Math.round(median / 7));
  return `${weeks}-week sprint${weeks === 1 ? "" : "s"}`;
}

export type AutofillResult = { fields: number; stakeholders: number; resources: number; timeline: number };

export async function autofillPmPlan(projectId: string): Promise<AutofillResult> {
  const project = await prisma.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      startDate: true,
      endDate: true,
      contractValue: true,
      projectType: true,
      pmPlan: { include: { stakeholders: true, resourceRows: true, timelineRows: true } },
      engagements: { include: { person: { select: { id: true, name: true } }, role: { select: { key: true, name: true } } }, orderBy: { createdAt: "asc" } },
      milestones: { select: { name: true, status: true, plannedDate: true, forecastDate: true } },
      sprints: { select: { startDate: true, endDate: true } },
      memberships: { where: { accessRole: "PM" }, select: { user: { select: { name: true } } } },
    },
  });
  const plan = project.pmPlan;
  if (!plan) throw new UserError("This project has no PM Plan.");

  const keyPeople = roleHolders(project.engagements.map((e) => ({ personId: e.personId, roleKey: e.role?.key ?? null, endDate: e.endDate, createdAt: e.createdAt })));
  const nameOf = (role: OwnerRole) => project.engagements.find((e) => e.personId === keyPeople[role])?.person?.name ?? null;
  const pmName = nameOf("PM") ?? project.memberships[0]?.user.name ?? null;
  const dev = devices(project.projectType);
  const xr = project.projectType === "VR" || project.projectType === "AR";

  const named = (role: OwnerRole) => (nameOf(role) ? ` (${escapeHtml(nameOf(role) as string)})` : "");
  const proposals: Partial<Record<PmPlanScalarField, string>> = {
    preparedBy: pmName ?? "",
    charterTimeline: project.startDate && project.endDate ? `${fmtDate(project.startDate)} to ${fmtDate(project.endDate)}` : "",
    charterBudget: project.contractValue > 0 ? `USD ${project.contractValue.toLocaleString("en-US")} contract value (fixed budget)` : "",
    methodApproach: "Scrum (agile delivery) within a fixed budget and scope; anything outside the scope goes through a change request.",
    methodCadence: sprintCadence(project.sprints),
    methodTools: "Jira (backlog, sprints, time), MS Teams (communication), SharePoint (project repository), Git (code), PM Portal (governance, milestones and QMS evidence).",
    methodCeremonies: ul([
      "Sprint planning at the start of each sprint; the sprint scope is shared with the client",
      "Daily scrum with the team",
      "Sprint review and demo with the client at the end of each sprint",
      "Retrospective at least monthly",
      "Backlog refinement with the team, tech lead and client",
      "Weekly status report with CPI/SPI",
      "Stakeholder status meeting at least monthly",
    ]),
    methodRoles: ul(
      OWNER_ROLES.filter((r) => keyPeople[r]).map((r) => `<strong>${OWNER_ROLE_LABELS[r]}</strong>${named(r)}: ${RESPONSIBILITY[r]}`)
    ).replace("<ul></ul>", ""),
    methodChangeMgmt:
      "<p>Work beyond the signed scope is raised in the CR Log, estimated in man-days and approved by the client in writing before it starts. An approved CR updates the WBS and, if it moves dates, the timeline.</p>",
    testLevels: "Unit, integration, functional, device/platform, regression and user acceptance testing (UAT).",
    testEnvironments: "Development, QA/Staging, UAT and Production.",
    testEntryCriteria: ul(["Build deployed to QA with release notes", "Test cases written from the SRS acceptance criteria", "No open blocker from the previous build"]),
    testExitCriteria: ul([
      "All critical and high test cases passed",
      "No open critical or high defects",
      `Performance budget met on ${dev}`,
      "Full regression passed on the release candidate",
    ]),
    testDefectMgmt:
      "<p>Defects are logged with a severity (Low, Medium, High, Critical) and priority, fixed in priority order and retested before they're closed. An open critical defect blocks a release.</p>",
    testUatProcess:
      "<p>The client tests the UAT build against agreed scripts. Defects found in UAT are logged on the UAT tab, fixed and retested. UAT ends with the client's written sign-off.</p>",
    testDeliverables: ul(["Test plan and test cases", "Test execution and defect reports", `Device test results on ${dev}`, "UAT scripts and sign-off"]),
    deployEnvironments: "Development, QA/Staging, UAT and Production.",
    deployReleaseStrategy: `<p>Each sprint's work goes to QA, then to UAT for client review. Production releases follow UAT sign-off, through the CI/CD pipeline with a gated production step${
      xr ? ", plus store submission (Meta Quest Store, Apple Vision Pro, SteamVR) where the project ships to a store" : ""
    }.</p>`,
    deploySteps:
      "<ol><li>Freeze the scope and tag the release candidate</li><li>Deploy to UAT and run the smoke test</li><li>Get the client's UAT sign-off</li><li>Deploy to production in the agreed window</li><li>Run the smoke test and post-deploy checks</li><li>Send the release notes to stakeholders</li></ol>",
    deployRollback:
      "<p>Every production release keeps the previous version ready to redeploy. If post-deploy checks fail, roll back to it within the agreed window, then investigate.</p>",
    deployGoliveChecklist: ul(["UAT signed off", "Security scan run and result recorded", "Release and rollback runbook reviewed", "Monitoring and alerts on", "Support contacts agreed"]),
    deployMonitoring: "<p>Logs, error alerts and uptime checks are watched closely for the first 48 hours after go-live, then as agreed in the support plan.</p>",
    escalationPath: `<p>Team member → Tech Lead${named("TECH_LEAD")} → Project Manager${pmName ? ` (${escapeHtml(pmName)})` : ""} → Delivery Head / TPM → Client sponsor. Anything blocking delivery for more than two working days moves up a level.</p>`,
  };

  const scalarData: Record<string, string | Date> = {};
  for (const [field, value] of Object.entries(proposals)) {
    const current = plan[field as keyof typeof plan];
    if (value && !(typeof current === "string" && current.trim())) scalarData[field] = value;
  }
  if (!plan.planDate) scalarData.planDate = new Date(new Date().setHours(0, 0, 0, 0));
  const fields = Object.keys(scalarData).length;
  if (fields) await prisma.pMPlan.update({ where: { id: plan.id }, data: scalarData });

  // Stakeholders: link the default rows to the project's key people.
  let stakeholders = 0;
  for (const row of plan.stakeholders) {
    const role = STAKEHOLDER_ROLE[row.stakeholder];
    if (row.personId || !role || !keyPeople[role]) continue;
    await prisma.stakeholderRow.update({ where: { id: row.id }, data: { personId: keyPeople[role] } });
    stakeholders++;
  }

  // Resource plan: one row per filled staffing row, only if the table is empty.
  let resources = 0;
  const filled = project.engagements.filter((e) => e.person);
  if (plan.resourceRows.length === 0 && filled.length > 0) {
    // Allocation is left for the PM: the staffing plan carries no capacity figure.
    const rows = filled.map((e, i) => {
      const roleKey = e.role?.key;
      return {
        pmPlanId: plan.id,
        order: i,
        role: `${e.role?.name ?? e.roleOnProject} — ${e.person?.name ?? ""}`,
        allocation: "",
        responsibility: isOwnerRole(roleKey) ? RESPONSIBILITY[roleKey] : "",
        backup: "",
      };
    });
    await prisma.resourceRow.createMany({ data: rows });
    resources = rows.length;
  }

  // Timeline: one phase per dated client milestone, only if the table has no
  // real phases yet (empty, or just untouched "New phase" placeholders).
  let timeline = 0;
  const placeholders = plan.timelineRows.filter((r) => r.phase.startsWith("New phase") && !r.start && !r.end);
  if (plan.timelineRows.length === placeholders.length) {
    const dated = project.milestones
      .map((m) => ({ ...m, due: milestoneDueDate(m) }))
      .filter((m): m is typeof m & { due: Date } => !!m.due)
      .sort((a, b) => a.due.getTime() - b.due.getTime());
    const rows: { phase: string; start: string; end: string; status: string }[] = [];
    let previous = project.startDate;
    for (const m of dated) {
      rows.push({
        phase: m.name,
        start: previous ? ymd(previous) : "",
        end: ymd(m.due),
        status: m.status === "COMPLETED" ? "Completed" : m.status === "IN_PROGRESS" ? "In Progress" : "Not Started",
      });
      previous = new Date(m.due.getFullYear(), m.due.getMonth(), m.due.getDate() + 1);
    }
    if (rows.length === 0 && project.startDate && project.endDate) {
      rows.push({ phase: "Project delivery", start: ymd(project.startDate), end: ymd(project.endDate), status: "Not Started" });
    }
    if (rows.length > 0) {
      if (placeholders.length) await prisma.timelineRow.deleteMany({ where: { id: { in: placeholders.map((r) => r.id) } } });
      await prisma.timelineRow.createMany({ data: rows.map((r, i) => ({ pmPlanId: plan.id, order: i, ...r })) });
      timeline = rows.length;
    }
  }

  return { fields, stakeholders, resources, timeline };
}
