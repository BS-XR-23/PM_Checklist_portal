import "server-only";
import type { ModuleName, Prisma, ProjectStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { computeModuleAccess, computeProjectAccess, type CurrentUser } from "@/lib/rbac";
import { memberProjectWhere } from "@/lib/project-visibility";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { isRiskOpen } from "@/lib/risks";
import { cleanQuery, escapeLike, excerpt, queryWords, rankGroups, searchableTypes, type SearchCandidate, type SearchResponse, type SearchType } from "@/lib/search-core";

// Enough to rank well without reading a whole table for a two-letter query.
const MAX_CANDIDATES = 200;

const has = (word: string) => ({ contains: escapeLike(word), mode: "insensitive" as const });

type ScopeProject = { id: string; name: string; status: ProjectStatus };

/** The live projects where this user can open a module (or, without one, the project itself). */
type Scope = (module?: ModuleName) => ScopeProject[];

const PROJECT_SELECT = { id: true, name: true, status: true } satisfies Prisma.ProjectSelect;

/**
 * Decided by computeProjectAccess and computeModuleAccess, like the pages
 * (lib/rbac.ts), from the user's current memberships: one query per search.
 */
async function loadScope(user: CurrentUser): Promise<Scope> {
  if (computeProjectAccess(user.role, null)) {
    const projects = await prisma.project.findMany({ where: { deletedAt: null }, select: PROJECT_SELECT });
    return (module) => (!module || computeModuleAccess(user.role, null, module) !== "NONE" ? projects : []);
  }
  const memberships = await prisma.projectMembership.findMany({
    where: { userId: user.id, project: { deletedAt: null, ...memberProjectWhere(user.id) } },
    select: { role: true, permissions: true, project: { select: PROJECT_SELECT } },
  });
  return (module) => memberships.filter((m) => !module || computeModuleAccess(user.role, m, module) !== "NONE").map((m) => m.project);
}

const ids = (projects: ScopeProject[]) => ({ in: projects.map((p) => p.id) });

/**
 * Items in these projects where every word is in the item's own text or its
 * project's name, and at least one is in its own text: "atlas login" finds
 * Atlas's login task, but "atlas" alone doesn't list everything in Atlas.
 *
 * Project names are matched here, not in the query: a join per word made
 * Postgres pick a plan many times slower on a large task list.
 */
const inItemOrProject = <T,>(projects: ScopeProject[], words: string[], own: (w: string) => T[]) => ({
  projectId: ids(projects),
  AND: [
    ...words.map((w) => ({ OR: [...own(w), { projectId: ids(projects.filter((p) => p.name.toLowerCase().includes(w))) }] })),
    { OR: words.flatMap(own) },
  ],
});

const byId = (projects: ScopeProject[]) => new Map(projects.map((p) => [p.id, p]));

const itemTag = (closed: string | null, project: { status: string }) => closed ?? (project.status === "ARCHIVED" ? "Archived" : null);

/** Every type's rows that contain all the words, for the types this user may see. */
const LOADERS: Record<SearchType, (words: string[], scope: Scope) => Promise<SearchCandidate[]>> = {
  async project(words, scope) {
    const rows = await prisma.project.findMany({
      where: {
        id: ids(scope()),
        AND: words.map((w) => ({ OR: [{ name: has(w) }, { client: has(w) }] })),
      },
      orderBy: { name: "asc" },
      take: MAX_CANDIDATES,
      select: { id: true, name: true, client: true, status: true },
    });
    return rows.map((p) => ({
      id: p.id,
      label: p.name,
      detail: p.client,
      tag: p.status === "ARCHIVED" ? "Archived" : null,
      href: `/projects/${p.id}/dashboard`,
      also: [p.client],
    }));
  },

  async deal(words) {
    const rows = await prisma.presalesProject.findMany({
      where: { deletedAt: null, AND: words.map((w) => ({ OR: [{ name: has(w) }, { client: has(w) }] })) },
      orderBy: { name: "asc" },
      take: MAX_CANDIDATES,
      select: { id: true, name: true, client: true, stage: true, outcome: true },
    });
    return rows.map((d) => ({
      id: d.id,
      label: d.name,
      detail: [d.client, d.outcome === "OPEN" ? PRESALES_STAGE_COLORS[d.stage].label : null].filter(Boolean).join(" · ") || null,
      tag: d.outcome === "WON" ? "Won" : d.outcome === "LOST" ? "Lost" : null,
      href: `/presales/${d.id}`,
      also: [d.client],
    }));
  },

  async client(words) {
    const rows = await prisma.client.findMany({
      where: { AND: words.map((w) => ({ OR: [{ name: has(w) }, { industry: has(w) }, { contacts: { some: { name: has(w) } } }] })) },
      orderBy: { name: "asc" },
      take: MAX_CANDIDATES,
      select: { id: true, name: true, industry: true, contacts: { select: { name: true } } },
    });
    return rows.map((c) => {
      // Say which contact matched: otherwise it isn't clear why the client is listed.
      const contact = c.contacts.find((x) => words.some((w) => x.name.toLowerCase().includes(w) && !c.name.toLowerCase().includes(w)));
      return {
        id: c.id,
        label: c.name,
        detail: contact ? `Contact: ${contact.name}` : c.industry,
        tag: null,
        href: `/clients/${c.id}`,
        also: [c.industry, ...c.contacts.map((x) => x.name)],
      };
    });
  },

  async person(words) {
    const rows = await prisma.person.findMany({
      where: { AND: words.map((w) => ({ OR: [{ name: has(w) }, { title: has(w) }, { email: has(w) }] })) },
      orderBy: { name: "asc" },
      take: MAX_CANDIDATES,
      select: { id: true, name: true, title: true, email: true },
    });
    return rows.map((p) => ({
      id: p.id,
      label: p.name,
      detail: [p.title, p.email].filter(Boolean).join(" · ") || null,
      tag: null,
      // People have no page of their own: open the list, filtered to this name.
      href: `/admin/people?q=${encodeURIComponent(p.name)}`,
      also: [p.title, p.email],
    }));
  },

  // Risks, CRs and tasks: only text every level of access can see. Notes, CR
  // rates and documents are hidden from Read Limited, so they aren't searched:
  // finding an item by them would give them away.
  async risk(words, scope) {
    const projects = scope("RISK_REGISTER");
    const rows = await prisma.riskItem.findMany({
      where: inItemOrProject(projects, words, (w): Prisma.RiskItemWhereInput[] => [{ description: has(w) }, { mitigation: has(w) }]),
      orderBy: [{ project: { status: "asc" } }, { dateRaised: { sort: "desc", nulls: "last" } }, { id: "asc" }],
      take: MAX_CANDIDATES,
      select: { id: true, projectId: true, type: true, description: true, mitigation: true, status: true },
    });
    const projectOf = byId(projects);
    return rows.map((x) => ({
      id: x.id,
      label: excerpt(x.description, words),
      fullLabel: x.description,
      detail: [projectOf.get(x.projectId)!.name, x.type, isRiskOpen(x.status) ? x.status : null].filter(Boolean).join(" · "),
      tag: itemTag(isRiskOpen(x.status) ? null : x.status, projectOf.get(x.projectId)!),
      href: `/projects/${x.projectId}/risks?item=${x.id}`,
      also: [x.mitigation, projectOf.get(x.projectId)!.name],
    }));
  },

  async cr(words, scope) {
    const projects = scope("CR_LOG");
    const rows = await prisma.changeRequest.findMany({
      where: inItemOrProject(projects, words, (w): Prisma.ChangeRequestWhereInput[] => [{ crCode: has(w) }, { title: has(w) }, { description: has(w) }]),
      orderBy: [{ project: { status: "asc" } }, { crCode: "asc" }, { id: "asc" }],
      take: MAX_CANDIDATES,
      select: { id: true, projectId: true, crCode: true, title: true, description: true, status: true },
    });
    const projectOf = byId(projects);
    return rows.map((x) => {
      const closed = x.status === "Completed" || x.status === "Rejected";
      return {
        id: x.id,
        label: `${x.crCode} ${x.title}`,
        detail: [projectOf.get(x.projectId)!.name, closed ? null : x.status].filter(Boolean).join(" · "),
        tag: itemTag(closed ? x.status : null, projectOf.get(x.projectId)!),
        href: `/projects/${x.projectId}/change-requests?item=${x.id}`,
        also: [x.description, projectOf.get(x.projectId)!.name],
      };
    });
  },

  async task(words, scope) {
    const projects = scope("DELIVERY");
    const rows = await prisma.wbsTask.findMany({
      where: inItemOrProject(projects, words, (w): Prisma.WbsTaskWhereInput[] => [{ wbsNumber: has(w) }, { title: has(w) }]),
      orderBy: [{ project: { status: "asc" } }, { pctComplete: "asc" }, { title: "asc" }, { id: "asc" }],
      take: MAX_CANDIDATES,
      select: { id: true, projectId: true, wbsNumber: true, title: true, pctComplete: true },
    });
    const projectOf = byId(projects);
    return rows.map((x) => ({
      id: x.id,
      label: x.title,
      // Ranked with its number too, so "2.10" puts task 2.10 first.
      fullLabel: `${x.wbsNumber} ${x.title}`.trim(),
      detail: [x.wbsNumber, projectOf.get(x.projectId)!.name].filter(Boolean).join(" · "),
      tag: itemTag(x.pctComplete >= 1 ? "Done" : null, projectOf.get(x.projectId)!),
      href: `/projects/${x.projectId}/delivery/tasks?item=${x.id}`,
      also: [projectOf.get(x.projectId)!.name],
    }));
  },
};

/** Searches everything this user may see. Only the types their role allows are queried at all. */
export async function globalSearch(user: CurrentUser, rawQuery: string | null): Promise<SearchResponse> {
  const q = cleanQuery(rawQuery);
  const words = queryWords(q);
  if (words.length === 0) return { q, groups: [] };
  const scope = await loadScope(user);
  const rows = await Promise.all(
    searchableTypes(user.role).map(async (type) => {
      const candidates = await LOADERS[type](words, scope);
      return { type, candidates, capped: candidates.length === MAX_CANDIDATES };
    })
  );
  return { q, groups: rankGroups(rows, words) };
}
