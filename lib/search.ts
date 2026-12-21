import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { computeProjectAccess, type CurrentUser } from "@/lib/rbac";
import { memberProjectWhere } from "@/lib/project-visibility";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { cleanQuery, escapeLike, queryWords, rankGroups, searchableTypes, type SearchCandidate, type SearchResponse, type SearchType } from "@/lib/search-core";

// Enough to rank well without reading a whole table for a two-letter query.
const MAX_CANDIDATES = 200;

const has = (word: string) => ({ contains: escapeLike(word), mode: "insensitive" as const });

/** Every type's rows that contain all the words, for the types this user may see. */
const LOADERS: Record<SearchType, (words: string[], user: CurrentUser) => Promise<SearchCandidate[]>> = {
  async project(words, user) {
    const seesAll = computeProjectAccess(user.role, null);
    const rows = await prisma.project.findMany({
      where: {
        deletedAt: null,
        AND: [...(seesAll ? [] : [memberProjectWhere(user.id)]), ...words.map((w): Prisma.ProjectWhereInput => ({ OR: [{ name: has(w) }, { client: has(w) }] }))],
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
};

/** Searches everything this user may see. Only the types their role allows are queried at all. */
export async function globalSearch(user: CurrentUser, rawQuery: string | null): Promise<SearchResponse> {
  const q = cleanQuery(rawQuery);
  const words = queryWords(q);
  if (words.length === 0) return { q, groups: [] };
  const rows = await Promise.all(searchableTypes(user.role).map(async (type) => ({ type, candidates: await LOADERS[type](words, user) })));
  return { q, groups: rankGroups(rows, words) };
}
