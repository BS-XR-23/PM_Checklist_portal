// Jira CSV re-import: reads a Jira issue export and works out what it changes
// on the project's WBS tasks, matched by Jira key = WBS#. Pure (no DB) —
// tested in jira-import.test.ts; the preview and apply actions are in
// app/projects/[projectId]/delivery/tasks/jira-actions.ts.
//
// The PM can upload a fresh export at any time: only values that differ
// change, and the preview lists every change before anything is saved.

import * as XLSX from "xlsx";
import { readWorkbook } from "@/lib/upload-rows";
import { UserError } from "@/lib/user-error";

export type JiraRow = {
  key: string;
  summary: string;
  status: string;
  statusCategory: string | null;
  storyPoints: number | null;
  /** Lifetime hours logged in Jira, or null when there are none: the portal's own hours then stay. */
  hours: number | null;
  /** The issue's latest sprint (Jira repeats the Sprint column per sprint). */
  sprint: string | null;
  assignee: string | null;
  /** An epic groups other issues, so it isn't work of its own. */
  epic: boolean;
};

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, " ");

const KEY_HEADERS = ["issue key", "key"];
const SUMMARY_HEADERS = ["summary"];
const STATUS_HEADERS = ["status"];
const CATEGORY_HEADERS = ["status category"];
const POINTS_HEADERS = ["custom field (story points)", "story points", "custom field (story point estimate)", "story point estimate"];
const HOURS_HEADERS = ["time spent", "σ time spent", "timespent"];
const SPRINT_HEADERS = ["sprint", "custom field (sprint)"];
const ASSIGNEE_HEADERS = ["assignee"];
const TYPE_HEADERS = ["issue type", "issuetype", "work type"];

export const isEpicType = (type: string | null) => (type ?? "").trim().toLowerCase() === "epic";

/**
 * A site can have two points fields, "Story Points" and "Story point
 * estimate", with only one of them filled in: the first real estimate wins.
 */
export function pickStoryPoints(values: (number | null)[]): number | null {
  return values.find((n) => n !== null && n > 0) ?? values.find((n) => n !== null) ?? null;
}

/** "3h 30m", "1d 2h", "45m", or a number of seconds (Jira's CSV default). */
export function parseJiraDuration(raw: unknown, hoursPerDay = 8): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw / 3600 : null;
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s) / 3600;
  let total = 0;
  let matched = false;
  for (const m of Array.from(s.matchAll(/(\d+(?:\.\d+)?)\s*([wdhm])/gi))) {
    matched = true;
    const n = Number(m[1]);
    const unit = m[2].toLowerCase();
    total += unit === "w" ? n * hoursPerDay * 5 : unit === "d" ? n * hoursPerDay : unit === "h" ? n : n / 60;
  }
  return matched ? total : null;
}

function parseNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === "") return null;
  const n = typeof raw === "number" ? raw : Number(String(raw).trim());
  return Number.isFinite(n) ? n : null;
}

/** Reads a Jira CSV (or an .xlsx saved from it). Throws when the key column is missing. */
export function parseJiraExport(buffer: ArrayBuffer | Buffer): JiraRow[] {
  const wb = readWorkbook(buffer);
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const grid: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
  if (grid.length < 2) throw new UserError("The file has no issue rows.");
  const headers = (grid[0] as unknown[]).map((h) => norm(String(h)));
  // In the order the names are listed, not the order of the file's columns.
  const find = (names: string[]) => names.map((n) => headers.indexOf(n)).find((i) => i >= 0) ?? -1;
  const findAll = (names: string[]) => headers.map((h, i) => (names.includes(h) ? i : -1)).filter((i) => i >= 0);

  const keyCol = find(KEY_HEADERS);
  if (keyCol < 0) throw new UserError('No "Issue key" column found. Export the issues from Jira as CSV (all fields or current fields) and upload that file.');
  const summaryCol = find(SUMMARY_HEADERS);
  const statusCol = find(STATUS_HEADERS);
  const categoryCol = find(CATEGORY_HEADERS);
  const pointsCols = POINTS_HEADERS.flatMap((n) => findAll([n]));
  const hoursCol = find(HOURS_HEADERS);
  const sprintCols = findAll(SPRINT_HEADERS);
  const assigneeCol = find(ASSIGNEE_HEADERS);
  const typeCol = find(TYPE_HEADERS);
  const cell = (row: unknown[], i: number) => (i >= 0 ? row[i] : undefined);
  const text = (row: unknown[], i: number) => {
    const v = cell(row, i);
    const s = v === undefined || v === null ? "" : String(v).trim();
    return s || null;
  };

  return grid
    .slice(1)
    .map((row) => {
      const sprints = sprintCols.map((i) => text(row, i)).filter((s): s is string => !!s);
      return {
        key: (text(row, keyCol) ?? "").toUpperCase(),
        summary: text(row, summaryCol) ?? "",
        status: text(row, statusCol) ?? "",
        statusCategory: text(row, categoryCol),
        storyPoints: pickStoryPoints(pointsCols.map((i) => parseNumber(cell(row, i)))),
        hours: parseJiraDuration(cell(row, hoursCol)) || null, // blank or 0, as in the live sync
        sprint: sprints.length ? sprints[sprints.length - 1] : null,
        assignee: text(row, assigneeCol),
        epic: isEpicType(text(row, typeCol)),
      };
    })
    .filter((r) => r.key);
}

const DONE_WORDS = ["done", "closed", "resolved", "complete", "completed", "released", "accepted"];
const TODO_WORDS = ["to do", "todo", "open", "backlog", "new", "selected for development", "ready", "reopened"];

/** Jira's three status categories, from "Status Category" when exported, else from the status name. */
export function statusCategoryOf(status: string, category: string | null): "todo" | "inprogress" | "done" {
  const c = (category ?? "").trim().toLowerCase();
  if (c === "done" || c === "complete") return "done";
  if (c === "to do" || c === "new") return "todo";
  if (c === "in progress" || c === "indeterminate") return "inprogress";
  const s = status.trim().toLowerCase();
  if (DONE_WORDS.includes(s)) return "done";
  if (TODO_WORDS.includes(s)) return "todo";
  return "inprogress";
}

const statusKey = (s: string) => s.trim().toLowerCase();

/**
 * % complete from the status: Done = 100%, To Do = 0%, anything in progress
 * keeps the PM's own figure when it's between 0 and 100%, else 50%.
 * `doneStatuses` are the in-progress statuses this project counts as complete
 * (such as "Dev done").
 */
export function pctFromStatus(status: string, category: string | null, current: number, doneStatuses: string[] = []): number {
  const cat = statusCategoryOf(status, category);
  if (cat === "done") return 1;
  if (cat === "inprogress" && doneStatuses.some((d) => statusKey(d) === statusKey(status))) return 1;
  if (cat === "todo") return 0;
  return current > 0 && current < 1 ? current : 0.5;
}

export type TaskForImport = {
  id: string;
  wbsNumber: string;
  title: string;
  storyPoints: number;
  pctComplete: number;
  actualHours: number;
  sprintId: string | null;
  personId: string | null;
};

export type SprintForImport = { id: string; name: string; closed: boolean };
export type PersonForImport = { id: string; name: string };

export type FieldChange = { field: "title" | "storyPoints" | "pctComplete" | "actualHours" | "sprint" | "assignee"; from: string; to: string };

/** Applied values (only the ones that change). */
export type TaskValues = { title?: string; storyPoints?: number; pctComplete?: number; actualHours?: number; sprintId?: string; personId?: string };

export type PlannedUpdate = {
  taskId: string;
  key: string;
  title: string;
  changes: FieldChange[];
  set: TaskValues;
  /** Why some of this row's values can't be applied. */
  notes: string[];
};

/** A Jira issue with no task yet, with everything it would be added with. */
export type NewIssue = { key: string; summary: string; epic: boolean; add: boolean; changes: FieldChange[]; set: TaskValues; notes: string[] };

export type ImportPlan = {
  updates: PlannedUpdate[];
  unchanged: number;
  /** Jira issues with no task: added as new tasks where `add` is true. */
  newIssues: NewIssue[];
  /** Sprints the portal has no sprint named after, and how many tasks would move there. */
  missingSprints: { name: string; tasks: number }[];
  /** Assignees who aren't on the project's team, and how many tasks are theirs. */
  missingPeople: { name: string; tasks: number }[];
  /** The file's in-progress statuses, and whether this project counts each as complete. */
  progressStatuses: { name: string; issues: number; complete: boolean }[];
  /** Keys of epics that are already tasks, from an import that didn't leave them out. */
  epicTasks: string[];
  /** Notes on the file as a whole. */
  warnings: string[];
};

export type PlanOptions = {
  /** Change titles to match Jira. The file import shows them first; the live sync has no preview, so it doesn't. */
  titles?: boolean;
  /** Add issues that have no task. */
  addNew?: boolean;
  /** Add epics too, when adding issues. */
  addEpics?: boolean;
  /** In-progress statuses that count as complete. */
  doneStatuses?: string[];
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const hrs = (n: number) => `${round(n, 1)} h`;

/** How names are compared: "Md. Rafi  Ahmed" and "MD Rafi Ahmed" are the same person. */
export const nameKey = (name: string) => name.normalize("NFKC").toLowerCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();

function tally<T extends { name: string }>(map: Map<string, T>, key: string, make: () => T, add: (t: T) => void) {
  const t = map.get(key) ?? make();
  add(t);
  map.set(key, t);
}

/**
 * Compares the export with the project's tasks: every change the import would
 * make, every task it would add, and why some values can't be applied.
 */
export function planJiraImport(rows: JiraRow[], tasks: TaskForImport[], sprints: SprintForImport[], people: PersonForImport[], options: PlanOptions = {}): ImportPlan {
  const byKey = new Map(tasks.filter((t) => t.wbsNumber.trim()).map((t) => [t.wbsNumber.trim().toUpperCase(), t]));
  const sprintByName = new Map(sprints.map((s) => [s.name.trim().toLowerCase(), s]));
  const sprintById = new Map(sprints.map((s) => [s.id, s]));
  const peopleByName = new Map<string, PersonForImport[]>();
  for (const p of people) peopleByName.set(nameKey(p.name), [...(peopleByName.get(nameKey(p.name)) ?? []), p]);
  const personById = new Map(people.map((p) => [p.id, p]));
  const missingSprints = new Map<string, { name: string; tasks: number }>();
  const missingPeople = new Map<string, { name: string; tasks: number }>();
  const statuses = new Map<string, { name: string; issues: number; complete: boolean }>();
  const sameName = new Set<string>();
  const seen = new Set<string>();
  const doneStatuses = options.doneStatuses ?? [];

  const plan: ImportPlan = { updates: [], unchanged: 0, newIssues: [], missingSprints: [], missingPeople: [], progressStatuses: [], epicTasks: [], warnings: [] };

  /** Everything one issue changes on a task. A new issue is compared with an empty task. */
  const compare = (row: JiraRow, task: TaskForImport, currentSprint: SprintForImport | null) => {
    const changes: FieldChange[] = [];
    const set: TaskValues = {};
    const notes: string[] = [];

    const summary = row.summary.trim();
    if (options.titles && summary && summary !== task.title.trim()) {
      set.title = summary;
      changes.push({ field: "title", from: task.title, to: summary });
    }

    if (row.storyPoints !== null && round(row.storyPoints) !== round(task.storyPoints)) {
      set.storyPoints = row.storyPoints;
      changes.push({ field: "storyPoints", from: String(task.storyPoints), to: String(row.storyPoints) });
    }

    // Sprint: move it to the issue's latest sprint when that's a portal sprint.
    let effectiveSprint = currentSprint;
    if (row.sprint) {
      const name = row.sprint.trim();
      const target = sprintByName.get(name.toLowerCase());
      if (!target) tally(missingSprints, name.toLowerCase(), () => ({ name, tasks: 0 }), (s) => s.tasks++);
      else if (target.id !== task.sprintId) {
        if (target.closed) notes.push(`Jira has it in "${target.name}", which is closed in the portal`);
        else {
          set.sprintId = target.id;
          changes.push({ field: "sprint", from: currentSprint?.name ?? "Backlog", to: target.name });
          effectiveSprint = target;
        }
      }
    }

    if (row.assignee) {
      const name = row.assignee.trim();
      const matches = peopleByName.get(nameKey(name)) ?? [];
      if (matches.length === 0) tally(missingPeople, nameKey(name), () => ({ name, tasks: 0 }), (p) => p.tasks++);
      else if (matches.some((p) => p.id === task.personId)) {
        // Already theirs.
      } else if (matches.length > 1) sameName.add(name);
      else {
        set.personId = matches[0].id;
        changes.push({ field: "assignee", from: (task.personId && personById.get(task.personId)?.name) || "Unassigned", to: matches[0].name });
      }
    }

    // Progress and hours are tracked per sprint: only on a task in an open sprint.
    const newPct = row.status ? pctFromStatus(row.status, row.statusCategory, task.pctComplete, doneStatuses) : null;
    const pctChanges = newPct !== null && round(newPct, 3) !== round(task.pctComplete, 3);
    const hoursChange = row.hours !== null && round(row.hours, 1) !== round(task.actualHours, 1);
    if (pctChanges || hoursChange) {
      if (!effectiveSprint) notes.push("progress and hours need the task in a sprint; Jira has no portal sprint for it");
      else {
        if (pctChanges) {
          set.pctComplete = newPct as number;
          changes.push({ field: "pctComplete", from: pct(task.pctComplete), to: `${pct(newPct as number)} (${row.status})` });
        }
        if (hoursChange) {
          set.actualHours = round(row.hours as number, 2);
          changes.push({ field: "actualHours", from: hrs(task.actualHours), to: hrs(row.hours as number) });
        }
      }
    }
    return { changes, set, notes };
  };

  for (const row of rows) {
    if (seen.has(row.key)) continue; // a key repeated in the file: the first row wins
    seen.add(row.key);
    const task = byKey.get(row.key);
    if (row.status && statusCategoryOf(row.status, row.statusCategory) === "inprogress") {
      const name = row.status.trim();
      tally(statuses, statusKey(name), () => ({ name, issues: 0, complete: doneStatuses.some((d) => statusKey(d) === statusKey(name)) }), (s) => s.issues++);
    }

    if (!task) {
      const add = !!options.addNew && (!row.epic || !!options.addEpics);
      const blank: TaskForImport = { id: "", wbsNumber: row.key, title: row.summary.trim() || row.key, storyPoints: 0, pctComplete: 0, actualHours: 0, sprintId: null, personId: null };
      // One that won't be added asks for no sprints or people.
      const values = add ? compare(row, blank, null) : { changes: [], set: {}, notes: [] };
      plan.newIssues.push({ key: row.key, summary: row.summary, epic: row.epic, add, ...values });
      continue;
    }
    if (row.epic) plan.epicTasks.push(row.key);

    const currentSprint = task.sprintId ? sprintById.get(task.sprintId) ?? null : null;
    if (currentSprint?.closed) {
      // A closed sprint's numbers are frozen: leave the task alone.
      const differs = (row.storyPoints !== null && round(row.storyPoints) !== round(task.storyPoints)) || (row.hours !== null && round(row.hours, 1) !== round(task.actualHours, 1));
      if (differs) plan.updates.push({ taskId: task.id, key: row.key, title: task.title, changes: [], set: {}, notes: [`its sprint "${currentSprint.name}" is closed, so nothing on it changes`] });
      else plan.unchanged++;
      continue;
    }

    const { changes, set, notes } = compare(row, task, currentSprint);
    if (changes.length || notes.length) plan.updates.push({ taskId: task.id, key: row.key, title: task.title, changes, set, notes });
    else plan.unchanged++;
  }

  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "en", { numeric: true });
  plan.missingSprints = Array.from(missingSprints.values()).sort(byName);
  plan.missingPeople = Array.from(missingPeople.values()).sort(byName);
  plan.progressStatuses = Array.from(statuses.values()).sort(byName);
  if (sameName.size) plan.warnings.push(`More than one person on this project's team is called ${Array.from(sameName).join(", ")}, so their tasks keep the current assignee.`);
  return plan;
}

/** For the live sync's log, where there's no one to offer the missing sprints to. */
export function missingSprintsNote(plan: ImportPlan): string | null {
  if (!plan.missingSprints.length) return null;
  return `No portal sprint named ${plan.missingSprints.map((s) => `"${s.name}"`).join(", ")}. Create it on Delivery → Sprints with the same name to move tasks into it.`;
}

/** The same for people who aren't on the team. */
export function missingPeopleNote(plan: ImportPlan): string | null {
  if (!plan.missingPeople.length) return null;
  return `Not on this project's team: ${plan.missingPeople.map((p) => p.name).join(", ")}. Their tasks keep the current assignee until they're added on the Team tab.`;
}

export function changeCount(plan: ImportPlan): number {
  return plan.updates.reduce((n, u) => n + u.changes.length, 0);
}
