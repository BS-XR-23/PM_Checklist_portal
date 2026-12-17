// Jira CSV re-import: reads a Jira issue export and works out what it changes
// on the project's WBS tasks, matched by Jira key = WBS#. Pure (no DB) —
// tested in jira-import.test.ts; the preview and apply actions are in
// app/projects/[projectId]/delivery/tasks/jira-actions.ts.
//
// The PM can upload a fresh export at any time: only values that differ
// change, and the preview lists every change before anything is saved.

import * as XLSX from "xlsx";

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
  const wb = XLSX.read(buffer, { type: buffer instanceof ArrayBuffer ? "array" : "buffer", raw: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const grid: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
  if (grid.length < 2) throw new Error("The file has no issue rows.");
  const headers = (grid[0] as unknown[]).map((h) => norm(String(h)));
  const find = (names: string[]) => headers.findIndex((h) => names.includes(h));
  const findAll = (names: string[]) => headers.map((h, i) => (names.includes(h) ? i : -1)).filter((i) => i >= 0);

  const keyCol = find(KEY_HEADERS);
  if (keyCol < 0) throw new Error('No "Issue key" column found. Export the issues from Jira as CSV (all fields or current fields) and upload that file.');
  const summaryCol = find(SUMMARY_HEADERS);
  const statusCol = find(STATUS_HEADERS);
  const categoryCol = find(CATEGORY_HEADERS);
  const pointsCol = find(POINTS_HEADERS);
  const hoursCol = find(HOURS_HEADERS);
  const sprintCols = findAll(SPRINT_HEADERS);
  const assigneeCol = find(ASSIGNEE_HEADERS);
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
        storyPoints: parseNumber(cell(row, pointsCol)),
        hours: parseJiraDuration(cell(row, hoursCol)) || null, // blank or 0, as in the live sync
        sprint: sprints.length ? sprints[sprints.length - 1] : null,
        assignee: text(row, assigneeCol),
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

/**
 * % complete from the status: Done = 100%, To Do = 0%, anything in progress
 * keeps the PM's own figure when it's between 0 and 100%, else 50%.
 */
export function pctFromStatus(status: string, category: string | null, current: number): number {
  const cat = statusCategoryOf(status, category);
  if (cat === "done") return 1;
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

export type PlannedUpdate = {
  taskId: string;
  key: string;
  title: string;
  changes: FieldChange[];
  /** Applied values (only the ones that change). */
  set: { title?: string; storyPoints?: number; pctComplete?: number; actualHours?: number; sprintId?: string; personId?: string };
  /** Why some of this row's values can't be applied. */
  notes: string[];
};

export type ImportPlan = {
  updates: PlannedUpdate[];
  unchanged: number;
  /** Jira issues with no task: offered as new tasks. */
  newIssues: { key: string; summary: string; storyPoints: number | null }[];
  /** Sprints the portal has no sprint named after, and how many tasks would move there. */
  missingSprints: { name: string; tasks: number }[];
  /** Notes on the file as a whole (people not on the project). */
  warnings: string[];
};

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const hrs = (n: number) => `${round(n, 1)} h`;

/**
 * Compares the export with the project's tasks: every change the import would
 * make, and why some can't be. Titles change only when asked for: the file
 * import shows them before saving, the live sync has no preview.
 */
export function planJiraImport(rows: JiraRow[], tasks: TaskForImport[], sprints: SprintForImport[], people: PersonForImport[], options: { titles?: boolean } = {}): ImportPlan {
  const byKey = new Map(tasks.filter((t) => t.wbsNumber.trim()).map((t) => [t.wbsNumber.trim().toUpperCase(), t]));
  const sprintByName = new Map(sprints.map((s) => [s.name.trim().toLowerCase(), s]));
  const sprintById = new Map(sprints.map((s) => [s.id, s]));
  const personByName = new Map(people.map((p) => [p.name.trim().toLowerCase(), p]));
  const personById = new Map(people.map((p) => [p.id, p]));
  const missingSprints = new Map<string, { name: string; tasks: number }>();
  const unknownPeople = new Set<string>();
  const seen = new Set<string>();

  const plan: ImportPlan = { updates: [], unchanged: 0, newIssues: [], missingSprints: [], warnings: [] };

  for (const row of rows) {
    if (seen.has(row.key)) continue; // a key repeated in the file: the first row wins
    seen.add(row.key);
    const task = byKey.get(row.key);
    if (!task) {
      plan.newIssues.push({ key: row.key, summary: row.summary, storyPoints: row.storyPoints });
      continue;
    }

    const changes: FieldChange[] = [];
    const set: PlannedUpdate["set"] = {};
    const notes: string[] = [];
    const currentSprint = task.sprintId ? sprintById.get(task.sprintId) ?? null : null;

    if (currentSprint?.closed) {
      // A closed sprint's numbers are frozen: leave the task alone.
      if (row.storyPoints !== null && round(row.storyPoints) !== round(task.storyPoints)) notes.push(`its sprint "${currentSprint.name}" is closed, so nothing on it changes`);
      else if (row.hours !== null && round(row.hours, 1) !== round(task.actualHours, 1)) notes.push(`its sprint "${currentSprint.name}" is closed, so nothing on it changes`);
      if (notes.length) plan.updates.push({ taskId: task.id, key: row.key, title: task.title, changes, set, notes });
      else plan.unchanged++;
      continue;
    }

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
      const sprintKey = row.sprint.trim().toLowerCase();
      const target = sprintByName.get(sprintKey);
      if (!target) missingSprints.set(sprintKey, { name: missingSprints.get(sprintKey)?.name ?? row.sprint.trim(), tasks: (missingSprints.get(sprintKey)?.tasks ?? 0) + 1 });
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
      const person = personByName.get(row.assignee.trim().toLowerCase());
      if (!person) unknownPeople.add(row.assignee);
      else if (person.id !== task.personId) {
        set.personId = person.id;
        changes.push({ field: "assignee", from: (task.personId && personById.get(task.personId)?.name) || "Unassigned", to: person.name });
      }
    }

    // Progress and hours are tracked per sprint: only on a task in an open sprint.
    const newPct = row.status ? pctFromStatus(row.status, row.statusCategory, task.pctComplete) : null;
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

    if (changes.length || notes.length) plan.updates.push({ taskId: task.id, key: row.key, title: task.title, changes, set, notes });
    else plan.unchanged++;
  }

  plan.missingSprints = Array.from(missingSprints.values());
  if (unknownPeople.size) plan.warnings.push(`Not on this project's team: ${Array.from(unknownPeople).join(", ")}. Their tasks keep the current assignee.`);
  return plan;
}

/** For the live sync's log, where there's no one to offer the missing sprints to. */
export function missingSprintsNote(plan: ImportPlan): string | null {
  if (!plan.missingSprints.length) return null;
  return `No portal sprint named ${plan.missingSprints.map((s) => `"${s.name}"`).join(", ")}. Create it on Delivery → Sprints with the same name to move tasks into it.`;
}

export function changeCount(plan: ImportPlan): number {
  return plan.updates.reduce((n, u) => n + u.changes.length, 0);
}
