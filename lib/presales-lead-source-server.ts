// Loads the source of a new presales lead (a change request or a project) and
// decides whether the user may start a lead from it (roadmap P2.5). The
// new-deal page uses it to prefill the form; the create action uses it again,
// so a crafted request can't link a deal to a source the user can't use.
import { prisma } from "@/lib/prisma";
import { isProjectPm, type CurrentUser } from "@/lib/rbac";
import { leadFromChangeRequest, leadFromProject, type LeadPrefill, type SourceProject } from "@/lib/presales-lead-source";
import { can } from "@/lib/access-core";

export type LeadSource = {
  projectId: string;
  projectName: string;
  changeRequestId: string | null;
  crCode: string | null;
  crTitle: string | null;
};

export type LoadedLeadSource =
  | { ok: true; source: LeadSource; prefill: LeadPrefill }
  | { ok: false; reason: "not-found" | "not-allowed" }
  | { ok: false; reason: "exists"; dealId: string; dealName: string };

/** Creating a lead from a source is for presales writers who run that project: Super Admin, or the project's PM. */
export async function canStartLeadFrom(user: CurrentUser, projectId: string): Promise<boolean> {
  if (!can(user, "projects.writeAll") && !can(user, "projects.lead")) return false;
  return isProjectPm(user, projectId);
}

const PROJECT_SELECT = {
  id: true,
  name: true,
  client: true,
  practiceArea: true,
  technology: true,
  deletedAt: true,
  clientRecord: { select: { industry: true } },
  memberships: { where: { accessRole: "PM" as const }, orderBy: { createdAt: "asc" as const }, take: 1, select: { user: { select: { person: { select: { id: true } } } } } },
} as const;

type LoadedProject = {
  name: string;
  client: string | null;
  practiceArea: string | null;
  technology: string | null;
  clientRecord: { industry: string | null } | null;
  memberships: { user: { person: { id: string } | null } }[];
};

const toSourceProject = (p: LoadedProject): SourceProject => ({
  name: p.name,
  client: p.client,
  practiceArea: p.practiceArea,
  technology: p.technology,
  industry: p.clientRecord?.industry ?? null,
  pmPersonId: p.memberships[0]?.user.person?.id ?? null,
});

export async function loadLeadSource(user: CurrentUser, from: { changeRequestId?: string | null; projectId?: string | null }): Promise<LoadedLeadSource> {
  if (from.changeRequestId) {
    const cr = await prisma.changeRequest.findUnique({
      where: { id: from.changeRequestId },
      include: {
        project: { select: PROJECT_SELECT },
        presalesLeads: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, take: 1, select: { id: true, name: true } },
      },
    });
    if (!cr || cr.project.deletedAt) return { ok: false, reason: "not-found" };
    if (!(await canStartLeadFrom(user, cr.projectId))) return { ok: false, reason: "not-allowed" };
    // One live lead per CR: a second click opens the first one instead of duplicating it.
    if (cr.presalesLeads[0]) return { ok: false, reason: "exists", dealId: cr.presalesLeads[0].id, dealName: cr.presalesLeads[0].name };
    return {
      ok: true,
      source: { projectId: cr.projectId, projectName: cr.project.name, changeRequestId: cr.id, crCode: cr.crCode, crTitle: cr.title },
      prefill: leadFromChangeRequest(toSourceProject(cr.project), cr),
    };
  }
  if (from.projectId) {
    const project = await prisma.project.findUnique({ where: { id: from.projectId }, select: { ...PROJECT_SELECT, closure: { select: { summary: true } } } });
    if (!project || project.deletedAt) return { ok: false, reason: "not-found" };
    if (!(await canStartLeadFrom(user, project.id))) return { ok: false, reason: "not-allowed" };
    return {
      ok: true,
      source: { projectId: project.id, projectName: project.name, changeRequestId: null, crCode: null, crTitle: null },
      prefill: leadFromProject(toSourceProject(project), project.closure?.summary ?? null),
    };
  }
  return { ok: false, reason: "not-found" };
}
