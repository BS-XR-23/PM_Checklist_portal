// Saved filters and views on the large lists (roadmap P5.3): what a view
// holds for each list, and the rules around it. Used by the lists
// themselves, lib/saved-views.ts and the server actions.

import { UserError } from "@/lib/user-error";

export const PAGE_SIZES = [10, 25, 50] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

/** "all" = no filter; "none" = nobody/no sprint. Anything else is the id of a sprint or person. */
export const ALL = "all";
export const NONE = "none";

export const TASK_SORTS = ["wbsNumber", "storyPoints", "done", "remaining"] as const;
export const RISK_TYPE_FILTERS = ["All", "Risk", "Issue", "Opportunity"] as const;
export const RISK_LEVEL_FILTERS = [ALL, "high", "medium", "low"] as const;
export const DEAL_OUTCOMES = ["ALL", "OPEN", "WON", "LOST", "DELETED"] as const;
export const DEAL_STAGES = [ALL, "LEAD", "QUALIFYING", "PROPOSAL", "NEGOTIATION"] as const;
export const DEAL_SORTS = ["updatedAt", "value", "closeDate", "name"] as const;
export const ENGAGEMENT_FILTERS = ["all", "on-project", "bench"] as const;
export const ACCOUNT_FILTERS = ["all", "linked", "unlinked", "owners-unlinked"] as const;

export type ViewStates = {
  tasks: { search: string; sprint: string; assignee: string; sort: { key: (typeof TASK_SORTS)[number]; dir: "asc" | "desc" } | null; pageSize: PageSize };
  risks: { search: string; type: (typeof RISK_TYPE_FILTERS)[number]; level: (typeof RISK_LEVEL_FILTERS)[number]; owner: string; showClosed: boolean };
  presales: { search: string; outcome: (typeof DEAL_OUTCOMES)[number]; owner: string; stage: (typeof DEAL_STAGES)[number]; sort: (typeof DEAL_SORTS)[number]; pageSize: PageSize };
  people: { search: string; engagement: (typeof ENGAGEMENT_FILTERS)[number]; account: (typeof ACCOUNT_FILTERS)[number]; nameOrder: "asc" | "desc"; pageSize: PageSize };
};
export type SavedViewList = keyof ViewStates;

/** How each list opens without a view. */
export const STANDARD_VIEWS: ViewStates = {
  tasks: { search: "", sprint: ALL, assignee: ALL, sort: null, pageSize: 10 },
  risks: { search: "", type: "All", level: ALL, owner: ALL, showClosed: false },
  presales: { search: "", outcome: "ALL", owner: ALL, stage: ALL, sort: "updatedAt", pageSize: 10 },
  people: { search: "", engagement: "all", account: "all", nameOrder: "asc", pageSize: 10 },
};

export const isSavedViewList = (x: unknown): x is SavedViewList => typeof x === "string" && Object.prototype.hasOwnProperty.call(STANDARD_VIEWS, x);
export const isProjectList = (list: SavedViewList) => list === "tasks" || list === "risks";

const oneOf = <T extends string | number>(x: unknown, options: readonly T[], otherwise: T): T => (options.includes(x as T) ? (x as T) : otherwise);
const text = (x: unknown) => (typeof x === "string" ? x.slice(0, 200) : "");
const idOr = (x: unknown) => (typeof x === "string" && /^[\w-]{1,64}$/.test(x) ? x : ALL);

const READERS: { [L in SavedViewList]: (x: Record<string, unknown>) => ViewStates[L] } = {
  tasks: (x) => {
    const sort = (x.sort ?? null) as { key?: unknown; dir?: unknown } | null;
    const key = TASK_SORTS.find((k) => k === sort?.key);
    return { search: text(x.search), sprint: idOr(x.sprint), assignee: idOr(x.assignee), sort: key ? { key, dir: sort?.dir === "desc" ? "desc" : "asc" } : null, pageSize: oneOf(x.pageSize, PAGE_SIZES, 10) };
  },
  risks: (x) => ({ search: text(x.search), type: oneOf(x.type, RISK_TYPE_FILTERS, "All"), level: oneOf(x.level, RISK_LEVEL_FILTERS, ALL), owner: idOr(x.owner), showClosed: x.showClosed === true }),
  presales: (x) => ({
    search: text(x.search),
    outcome: oneOf(x.outcome, DEAL_OUTCOMES, "ALL"),
    owner: idOr(x.owner),
    stage: oneOf(x.stage, DEAL_STAGES, ALL),
    sort: oneOf(x.sort, DEAL_SORTS, "updatedAt"),
    pageSize: oneOf(x.pageSize, PAGE_SIZES, 10),
  }),
  people: (x) => ({
    search: text(x.search),
    engagement: oneOf(x.engagement, ENGAGEMENT_FILTERS, "all"),
    account: oneOf(x.account, ACCOUNT_FILTERS, "all"),
    nameOrder: x.nameOrder === "desc" ? "desc" : "asc",
    pageSize: oneOf(x.pageSize, PAGE_SIZES, 10),
  }),
};

/**
 * Whatever was sent or stored, as a complete state for this list: a missing,
 * unknown or no longer valid part is back to the standard. So a view saved
 * before a filter changed still opens.
 */
export function readViewState<L extends SavedViewList>(list: L, x: unknown): ViewStates[L] {
  return READERS[list](x && typeof x === "object" ? (x as Record<string, unknown>) : {});
}

/** Both from readViewState or the lists, so the same parts in the same order after reading. */
export function sameViewState<L extends SavedViewList>(list: L, a: ViewStates[L], b: ViewStates[L]): boolean {
  return JSON.stringify(readViewState(list, a)) === JSON.stringify(readViewState(list, b));
}

/**
 * A task or risk view that picks a sprint or a person means something on that
 * project only, so it's kept with it. Every other one works on all projects.
 */
export function isForOneProject<L extends SavedViewList>(list: L, state: ViewStates[L]): boolean {
  const isId = (x: string) => x !== ALL && x !== NONE;
  if (list === "tasks") return isId((state as ViewStates["tasks"]).sprint) || isId((state as ViewStates["tasks"]).assignee);
  if (list === "risks") return isId((state as ViewStates["risks"]).owner);
  return false;
}

export type SavedViewItem<L extends SavedViewList = SavedViewList> = { id: string; name: string; state: ViewStates[L]; isDefault: boolean; projectId: string | null };

/** The view the list opens with: this project's own default, else the one for all projects. */
export function openingView<L extends SavedViewList>(views: SavedViewItem<L>[]): SavedViewItem<L> | null {
  return views.find((v) => v.isDefault && v.projectId) ?? views.find((v) => v.isDefault) ?? null;
}

export const MAX_VIEW_NAME = 60;
/** Per person and list. */
export const MAX_VIEWS = 30;

/** Trimmed, on one line. Throws what to tell the person when it can't be used. */
export function viewName(x: unknown): string {
  const name = typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new UserError("Give the view a name.");
  if (name.length > MAX_VIEW_NAME) throw new UserError(`Keep the name to ${MAX_VIEW_NAME} characters.`);
  return name;
}

export const sameViewName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
