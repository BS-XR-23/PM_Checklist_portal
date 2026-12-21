import { describe, it, expect } from "vitest";
import { newSprintProblem } from "./jira-new-sprint";
import { changeCount, missingPeopleNote, missingSprintsNote, nameKey, parseJiraDuration, parseJiraExport, pctFromStatus, planJiraImport, statusCategoryOf, type JiraRow, type TaskForImport } from "./jira-import";

const csv = (s: string) => Buffer.from(s, "utf8");

describe("parseJiraExport", () => {
  it("reads the columns Jira exports, taking the last of repeated Sprint columns", () => {
    const rows = parseJiraExport(
      csv(
        "Summary,Issue key,Status,Custom field (Story Points),Time Spent,Sprint,Sprint,Assignee\n" +
          "Login page,app-12,In Progress,5,27000,Sprint 1,Sprint 2,Rafi Ahmed\n" +
          "Signup,APP-13,Done,3,,,,\n" +
          ",,,,,,,\n"
      )
    );
    expect(rows).toEqual([
      { key: "APP-12", summary: "Login page", status: "In Progress", statusCategory: null, storyPoints: 5, hours: 7.5, sprint: "Sprint 2", assignee: "Rafi Ahmed", epic: false },
      { key: "APP-13", summary: "Signup", status: "Done", statusCategory: null, storyPoints: 3, hours: null, sprint: null, assignee: null, epic: false },
    ]);
  });
  it("reads whichever story points column is filled in", () => {
    // A Jira site with both fields exports both columns, and the unused one comes first.
    const rows = parseJiraExport(csv("Issue key,Status,Custom field (Story Points),Custom field (Story point estimate)\nA-1,To Do,,0.5\nA-2,To Do,3,\nA-3,To Do,0,2\nA-4,To Do,5,8\nA-5,To Do,0,\nA-6,To Do,,\n"));
    expect(rows.map((r) => r.storyPoints)).toEqual([0.5, 3, 2, 5, 0, null]);
  });
  it("takes an issue's own time, not the total with its sub-tasks, whichever column comes first", () => {
    expect(parseJiraExport(csv("Issue key,Status,Σ Time Spent,Time Spent\nA-1,Done,7200,3600\n"))[0].hours).toBe(1);
  });
  it("marks epics", () => {
    expect(parseJiraExport(csv("Issue key,Issue Type,Status\nA-1,Epic,To Do\nA-2,Story,To Do\n")).map((r) => r.epic)).toEqual([true, false]);
  });
  it("keeps names and titles that aren't in English letters", () => {
    expect(parseJiraExport(csv("Issue key,Summary,Status,Assignee\nA-1,লগইন পাতা – v2,To Do,José Ñandú\n"))[0]).toMatchObject({ summary: "লগইন পাতা – v2", assignee: "José Ñandú" });
  });
  it("needs the key column", () => {
    expect(() => parseJiraExport(csv("Summary,Status\nA,Done\n"))).toThrow(/Issue key/);
  });
  it("keeps the portal's hours when Jira has no time logged (blank or 0)", () => {
    const rows = parseJiraExport(csv("Issue key,Status,Time Spent\nA-1,In Progress,\nA-2,In Progress,0\nA-3,In Progress,7200\n"));
    expect(rows.map((r) => r.hours)).toEqual([null, null, 2]);
    const tasks: TaskForImport[] = rows.map((r) => ({ id: r.key, wbsNumber: r.key, title: r.key, storyPoints: 1, pctComplete: 0.5, actualHours: 12, sprintId: "s1", personId: null }));
    const plan = planJiraImport(rows, tasks, [{ id: "s1", name: "Sprint 1", closed: false }], []);
    expect(plan.unchanged).toBe(2);
    expect(plan.updates.map((u) => [u.key, u.set])).toEqual([["A-3", { actualHours: 2 }]]);
  });
  it("reports hours as unknown when the export has no time column", () => {
    expect(parseJiraExport(csv("Issue key,Status\nA-1,Done\n"))[0].hours).toBeNull();
  });
});

describe("durations and statuses", () => {
  it("reads seconds and Jira's 1d 2h 30m format", () => {
    expect(parseJiraDuration(3600)).toBe(1);
    expect(parseJiraDuration("5400")).toBe(1.5);
    expect(parseJiraDuration("1d 2h 30m")).toBe(10.5);
    expect(parseJiraDuration("1w")).toBe(40);
    expect(parseJiraDuration("")).toBeNull();
    expect(parseJiraDuration("soon")).toBeNull();
  });
  it("maps status to a category, preferring the exported category", () => {
    expect(statusCategoryOf("Closed", null)).toBe("done");
    expect(statusCategoryOf("Backlog", null)).toBe("todo");
    expect(statusCategoryOf("Code Review", null)).toBe("inprogress");
    expect(statusCategoryOf("Shipped", "Done")).toBe("done");
  });
  it("sets % complete: Done 100%, To Do 0%, in progress keeps the PM's figure", () => {
    expect(pctFromStatus("Done", null, 0.3)).toBe(1);
    expect(pctFromStatus("To Do", null, 0.3)).toBe(0);
    expect(pctFromStatus("In Review", null, 0.8)).toBe(0.8);
    expect(pctFromStatus("In Review", null, 0)).toBe(0.5);
    expect(pctFromStatus("In Review", null, 1)).toBe(0.5);
  });
  it("counts a status the project calls complete as 100%, but never one Jira calls To Do", () => {
    expect(pctFromStatus("DEV DONE", "In Progress", 0, ["Dev done"])).toBe(1);
    expect(pctFromStatus("In Review", "In Progress", 0, ["Dev done"])).toBe(0.5);
    expect(pctFromStatus("Dev done", "To Do", 0, ["Dev done"])).toBe(0);
  });
});

describe("planJiraImport", () => {
  const sprints = [
    { id: "s1", name: "Sprint 1", closed: true },
    { id: "s2", name: "Sprint 2", closed: false },
  ];
  const people = [{ id: "p1", name: "Rafi Ahmed" }];
  const task = (over: Partial<TaskForImport>): TaskForImport => ({
    id: "t", wbsNumber: "APP-1", title: "T", storyPoints: 3, pctComplete: 0, actualHours: 0, sprintId: "s2", personId: null, ...over,
  });
  const row = (over: Partial<JiraRow>): JiraRow => ({
    key: "APP-1", summary: "T", status: "", statusCategory: null, storyPoints: null, hours: null, sprint: null, assignee: null, epic: false, ...over,
  });

  it("lists every changed value on a matched task", () => {
    const plan = planJiraImport([row({ status: "Done", storyPoints: 5, hours: 6, assignee: "rafi ahmed" })], [task({})], sprints, people);
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0].set).toEqual({ storyPoints: 5, personId: "p1", pctComplete: 1, actualHours: 6 });
    expect(plan.updates[0].changes.map((c) => c.field)).toEqual(["storyPoints", "assignee", "pctComplete", "actualHours"]);
    expect(changeCount(plan)).toBe(4);
  });
  it("counts identical rows as unchanged", () => {
    const plan = planJiraImport([row({ status: "To Do", storyPoints: 3, hours: 0 })], [task({})], sprints, people);
    expect(plan).toMatchObject({ updates: [], unchanged: 1 });
  });
  it("moves a backlog task into the issue's open sprint so progress can be tracked", () => {
    const plan = planJiraImport([row({ status: "In Progress", sprint: "sprint 2" })], [task({ sprintId: null })], sprints, people);
    expect(plan.updates[0].set).toEqual({ sprintId: "s2", pctComplete: 0.5 });
  });
  it("leaves tasks in closed sprints alone, and says why", () => {
    const plan = planJiraImport([row({ storyPoints: 8 })], [task({ sprintId: "s1" })], sprints, people);
    expect(plan.updates[0].set).toEqual({});
    expect(plan.updates[0].notes[0]).toMatch(/closed/);
  });
  it("won't track progress on a task that has no sprint", () => {
    const plan = planJiraImport([row({ status: "Done" })], [task({ sprintId: null })], sprints, people);
    expect(plan.updates[0].set).toEqual({});
    expect(plan.updates[0].notes[0]).toMatch(/sprint/);
  });
  it("offers unknown keys as new tasks and warns about unknown sprints and people", () => {
    const plan = planJiraImport(
      [row({ key: "APP-9", summary: "New thing", storyPoints: 2 }), row({ sprint: "Sprint 7", assignee: "Ghost" })],
      [task({})],
      sprints,
      people
    );
    expect(plan.newIssues).toEqual([{ key: "APP-9", summary: "New thing", epic: false, add: false, changes: [], set: {}, notes: [] }]);
    expect(plan.missingSprints).toEqual([{ name: "Sprint 7", tasks: 1 }]);
    expect(missingSprintsNote(plan)).toMatch(/"Sprint 7"/);
    expect(plan.missingPeople).toEqual([{ name: "Ghost", tasks: 1 }]);
    expect(missingPeopleNote(plan)).toMatch(/Ghost/);
  });
  it("adds a new issue with its points, sprint, assignee, progress and hours in one go", () => {
    const plan = planJiraImport([row({ key: "APP-9", summary: "New", status: "Done", storyPoints: 0.5, hours: 4, sprint: "Sprint 2", assignee: "Rafi Ahmed" })], [], sprints, people, { addNew: true, titles: true });
    expect(plan.newIssues[0]).toMatchObject({ add: true, set: { storyPoints: 0.5, sprintId: "s2", personId: "p1", pctComplete: 1, actualHours: 4 }, notes: [] });
    expect(plan.newIssues[0].changes.map((c) => c.field)).not.toContain("title");
  });
  it("puts a new issue whose sprint is closed or missing in the backlog, without progress, and says why", () => {
    const rows = [row({ key: "APP-8", status: "Done", hours: 2, sprint: "Sprint 1" }), row({ key: "APP-9", status: "Done", sprint: "Sprint 7" })];
    const plan = planJiraImport(rows, [], sprints, people, { addNew: true });
    expect(plan.newIssues.map((i) => i.set)).toEqual([{}, {}]);
    expect(plan.newIssues[0].notes.join(" ")).toMatch(/closed/);
    expect(plan.missingSprints).toEqual([{ name: "Sprint 7", tasks: 1 }]);
  });
  it("leaves epics out unless asked, without asking for their sprints or people", () => {
    const rows = [row({ key: "APP-9", epic: true, sprint: "Sprint 7", assignee: "Ghost" }), row({ epic: true })];
    const plan = planJiraImport(rows, [task({})], sprints, people, { addNew: true });
    expect(plan.newIssues[0]).toMatchObject({ epic: true, add: false });
    expect(plan).toMatchObject({ missingSprints: [], missingPeople: [], epicTasks: ["APP-1"] });
    expect(planJiraImport(rows, [task({})], sprints, people, { addNew: true, addEpics: true }).newIssues[0].add).toBe(true);
    expect(planJiraImport(rows, [task({})], sprints, people, { addEpics: true }).newIssues[0].add).toBe(false);
  });
  it("matches names whatever their capitals, dots and spaces, but not a missing Md", () => {
    expect(nameKey("Md. Rafi  Ahmed ")).toBe(nameKey("MD Rafi Ahmed"));
    expect(nameKey("Rafi Ahmed")).not.toBe(nameKey("Md. Rafi Ahmed"));
  });
  it("doesn't guess between two people with the same name", () => {
    const two = [...people, { id: "p2", name: "RAFI AHMED" }];
    const plan = planJiraImport([row({ assignee: "Rafi Ahmed" })], [task({})], sprints, two);
    expect(plan.updates).toEqual([]);
    expect(plan.warnings[0]).toMatch(/Rafi Ahmed/);
    expect(planJiraImport([row({ assignee: "Rafi Ahmed" })], [task({ personId: "p2" })], sprints, two)).toMatchObject({ updates: [], unchanged: 1, warnings: [] });
  });
  it("lists the file's in-progress statuses and which count as complete", () => {
    const rows = [row({ status: "DEV DONE" }), row({ key: "APP-2", status: "Dev Done" }), row({ key: "APP-3", status: "In Review" }), row({ key: "APP-4", status: "Done" }), row({ key: "APP-5", status: "To Do" })];
    const plan = planJiraImport(rows, [task({})], sprints, people, { doneStatuses: ["dev done"] });
    expect(plan.progressStatuses).toEqual([{ name: "DEV DONE", issues: 2, complete: true }, { name: "In Review", issues: 1, complete: false }]);
    expect(plan.updates[0].set).toEqual({ pctComplete: 1 });
  });
  it("changes titles only when asked to, and never to blank", () => {
    const rows = [row({ summary: " New title " }), row({ key: "APP-2", summary: "" })];
    const tasks = [task({ title: "Old title" }), task({ id: "t2", wbsNumber: "APP-2" })];
    expect(planJiraImport(rows, tasks, sprints, people).updates).toEqual([]);
    const plan = planJiraImport(rows, tasks, sprints, people, { titles: true });
    expect(plan.updates).toHaveLength(1);
    expect(plan.updates[0]).toMatchObject({ set: { title: "New title" }, changes: [{ field: "title", from: "Old title", to: "New title" }] });
  });
  it("leaves titles in closed sprints alone", () => {
    const plan = planJiraImport([row({ summary: "New title" })], [task({ sprintId: "s1" })], sprints, people, { titles: true });
    expect(plan).toMatchObject({ updates: [], unchanged: 1 });
  });
  it("counts the tasks waiting for each missing sprint, whatever its capitals", () => {
    const rows = [row({ sprint: "Sprint 7" }), row({ key: "APP-2", sprint: "SPRINT 7 " }), row({ key: "APP-3", sprint: "Sprint 8" })];
    const tasks = ["APP-1", "APP-2", "APP-3"].map((k) => task({ id: k, wbsNumber: k }));
    expect(planJiraImport(rows, tasks, sprints, people).missingSprints).toEqual([{ name: "Sprint 7", tasks: 2 }, { name: "Sprint 8", tasks: 1 }]);
  });
  it("matches keys case-insensitively and uses the first of repeated rows", () => {
    const plan = planJiraImport([row({ key: "APP-1", storyPoints: 5 }), row({ key: "APP-1", storyPoints: 8 })], [task({ wbsNumber: "app-1" })], sprints, people);
    expect(plan.updates[0].set.storyPoints).toBe(5);
  });
});

describe("newSprintProblem", () => {
  const s = (startDate: string, endDate: string) => newSprintProblem({ name: "Sprint 7", startDate, endDate });
  it("needs two real dates in order", () => {
    expect(s("2026-12-20", "2027-01-02")).toBeNull();
    expect(s("2026-12-20", "2026-12-20")).toBeNull();
    expect(s("", "2027-01-02")).toMatch(/start and end date/);
    expect(s("2026-12-20", "22027-01-02")).toMatch(/start and end date/);
    expect(s("2026-02-31", "2027-01-02")).toMatch(/start and end date/);
    expect(s("2027-01-02", "2026-12-20")).toMatch(/ends before/);
  });
});
