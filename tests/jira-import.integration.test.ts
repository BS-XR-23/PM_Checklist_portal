// The Jira file import end to end on a real database, through its two server
// actions: the preview saves nothing, missing sprints are created with the
// dates given, and titles and hours follow the options.
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
let sessionUserId: string | null = null;
vi.mock("next-auth", () => ({ getServerSession: () => Promise.resolve(sessionUserId ? { user: { id: sessionUserId } } : null) }));

import { applyJiraImport, previewJiraImport } from "@/app/projects/[projectId]/delivery/tasks/jira-actions";
import { toDateInputValue } from "@/lib/format";
import { encryptSecret } from "@/lib/integrations/secrets";
import { setJiraFetchForTests, syncJiraProject } from "@/lib/integrations/jira-sync";

const CSV = "Issue key,Summary,Status,Time Spent,Sprint\nAPP-1,New title,Done,,Sprint 7\nAPP-2,Same,In Progress,7200,Sprint 7\nAPP-3,Brand new,To Do,,Sprint 8\n";
const file = (csv = CSV) => {
  const fd = new FormData();
  fd.set("file", new Blob([csv], { type: "text/csv" }), "jira.csv");
  return fd;
};
const choices = { titles: true, createNew: true, epics: false };
const look = { ...choices, withSprints: [] as string[], withPeople: [] as string[] };
const dates = { name: "sprint 7", startDate: "2026-12-20", endDate: "2027-01-02" };

describe("Jira file import", () => {
  let projectId: string;
  let pmId: string;
  let outsiderId: string;

  beforeAll(async () => {
    const user = (n: string) => prisma.user.create({ data: { email: `test-jira-${n}-${Date.now()}@example.test`, name: `Test ${n}`, passwordHash: "", role: "PM" } });
    pmId = (await user("pm")).id;
    outsiderId = (await user("outsider")).id;
    projectId = (await prisma.project.create({ data: { name: "[TEST] Jira import" } })).id;
    await prisma.projectMembership.create({ data: { userId: pmId, projectId, role: "PM" } });
  });
  beforeEach(async () => {
    sessionUserId = pmId;
    await prisma.wbsTask.deleteMany({ where: { projectId } });
    await prisma.sprint.deleteMany({ where: { projectId } });
    const s = await prisma.sprint.create({ data: { projectId, name: "Sprint 6", startDate: new Date(2026, 11, 1), endDate: new Date(2026, 11, 14) } });
    await prisma.wbsTask.createMany({
      data: [
        { projectId, wbsNumber: "APP-1", title: "Old title", storyPoints: 3, actualHours: 12, pctComplete: 0.5, sprintId: s.id },
        { projectId, wbsNumber: "APP-2", title: "Same", storyPoints: 2 },
      ],
    });
  });
  afterAll(async () => {
    await prisma.project.delete({ where: { id: projectId } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: [pmId, outsiderId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [pmId, outsiderId] } } });
  });
  const tasks = () => prisma.wbsTask.findMany({ where: { projectId }, orderBy: { wbsNumber: "asc" }, include: { sprint: true } });
  const sprintNames = async () => (await prisma.sprint.findMany({ where: { projectId }, orderBy: { name: "asc" } })).map((s) => s.name);

  it("previews a ticked sprint without saving anything", async () => {
    const before = await tasks();
    const { plan: plain } = await previewJiraImport(projectId, file(), { ...look, createNew: false });
    expect(plain.missingSprints).toEqual([{ name: "Sprint 7", tasks: 2 }]);
    expect(plain.updates.flatMap((u) => u.changes).some((c) => c.field === "sprint")).toBe(false);

    const { plan: ticked } = await previewJiraImport(projectId, file(), { ...look, createNew: false, withSprints: ["Sprint 7"] });
    expect(ticked.missingSprints).toEqual([{ name: "Sprint 7", tasks: 2 }]); // still listed, so it can be unticked
    expect(ticked.updates.flatMap((u) => u.changes).filter((c) => c.field === "sprint").map((c) => [c.from, c.to])).toEqual([["Sprint 6", "Sprint 7"], ["Backlog", "Sprint 7"]]);

    expect(await tasks()).toEqual(before);
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  it("creates the sprint as a draft, moves its tasks, updates titles and keeps hours Jira doesn't have", async () => {
    const r = await applyJiraImport(projectId, file(), { ...choices, newSprints: [dates], newPeople: [] });
    expect(r).toEqual({ updated: 2, created: 1, sprints: 1, people: 0, failed: [] });
    const sprint = await prisma.sprint.findFirstOrThrow({ where: { projectId, name: "Sprint 7" } });
    expect([toDateInputValue(sprint.startDate), toDateInputValue(sprint.endDate), sprint.startedAt]).toEqual(["2026-12-20", "2027-01-02", null]);
    expect((await tasks()).map((t) => [t.wbsNumber, t.title, t.sprint?.name ?? null, t.pctComplete, t.actualHours])).toEqual([
      ["APP-1", "New title", "Sprint 7", 1, 12],
      ["APP-2", "Same", "Sprint 7", 0.5, 2],
      ["APP-3", "Brand new", null, 0, 0],
    ]);
    // The same file again finds only the task it added, whose sprint is still missing.
    const { plan: again } = await previewJiraImport(projectId, file(), look);
    expect(again).toMatchObject({ updates: [], newIssues: [], missingSprints: [{ name: "Sprint 8", tasks: 1 }] });
  });

  it("leaves titles and sprints alone when they aren't ticked", async () => {
    await applyJiraImport(projectId, file(), { ...choices, createNew: false, titles: false, newSprints: [], newPeople: [] });
    expect((await tasks()).map((t) => [t.title, t.sprint?.name ?? null])).toEqual([["Old title", "Sprint 6"], ["Same", null]]);
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  it("saves nothing when a date is wrong, and ignores sprints the file doesn't mention", async () => {
    const before = await tasks();
    await expect(applyJiraImport(projectId, file(), { ...choices, newSprints: [{ ...dates, endDate: "2026-12-01" }], newPeople: [] })).rejects.toThrow(/ends before/);
    expect(await tasks()).toEqual(before);
    const r = await applyJiraImport(projectId, file(), { ...choices, createNew: false, titles: false, newSprints: [{ ...dates, name: "Made up" }, { ...dates, name: "Sprint 6" }], newPeople: [] });
    expect(r.sprints).toBe(0);
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  it("refuses someone who isn't on the project", async () => {
    sessionUserId = outsiderId;
    await expect(previewJiraImport(projectId, file(), look)).rejects.toThrow();
    await expect(applyJiraImport(projectId, file(), { ...choices, newSprints: [dates], newPeople: [] })).rejects.toThrow();
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  describe("the whole of Jira in one import", () => {
    // Shaped like a real export: the empty points column first, an epic, and a status Jira calls in progress.
    const FULL =
      "Summary,Issue key,Issue Type,Status,Assignee,Time Spent,Sprint,Custom field (Story Points),Custom field (Story point estimate),Status Category\n" +
      "Scene,NEW-1,Epic,To Do,,,,,,To Do\n" +
      "Room,NEW-2,Task,DEV DONE,md rafi ahmed,14400,Sprint 7,,0.5,In Progress\n" +
      "Panel,NEW-3,Task,To Do,Not In People,,Sprint 7,,0.25,To Do\n" +
      "Later,NEW-4,Task,To Do,md rafi ahmed,,,,1,To Do\n";
    let personId: string;
    let roleId: string;
    let competencyId: string;
    const stamp = Date.now();

    beforeAll(async () => {
      competencyId = (await prisma.competency.create({ data: { level: `test-${stamp}`, multiplier: 1.5 } })).id;
      personId = (await prisma.person.create({ data: { name: "Md. Rafi  Ahmed", competencyId } })).id;
      roleId = (await prisma.projectRole.create({ data: { key: `TEST_${stamp}`, name: `Test role ${stamp}` } })).id;
    });
    beforeEach(async () => {
      await prisma.projectEngagement.deleteMany({ where: { projectId } });
      await prisma.projectIntegration.deleteMany({ where: { projectId } });
    });
    afterAll(async () => {
      await prisma.projectEngagement.deleteMany({ where: { projectId } });
      await prisma.person.delete({ where: { id: personId } });
      await prisma.projectRole.delete({ where: { id: roleId } });
      await prisma.competency.delete({ where: { id: competencyId } });
    });
    const added = async () =>
      (await prisma.wbsTask.findMany({ where: { projectId, wbsNumber: { startsWith: "NEW-" } }, orderBy: { wbsNumber: "asc" }, include: { sprint: true } })).map((t) => [t.wbsNumber, t.storyPoints, t.sprint?.name ?? null, t.personName, t.pctComplete, t.actualHours, t.sprintEntryHours, t.competencyMultiplier]);

    it("brings in points, sprint, assignee, progress and hours, and finds nothing the second time", async () => {
      const first = await previewJiraImport(projectId, file(FULL), look);
      expect(first.canManage).toBe(true);
      expect(first.people).toEqual([
        { name: "md rafi ahmed", tasks: 2, person: { id: personId, name: "Md. Rafi  Ahmed", title: null, hasAccount: false }, ambiguous: false },
        { name: "Not In People", tasks: 1, person: null, ambiguous: false },
      ]);
      expect(first.roles.some((r) => r.id === roleId)).toBe(true);
      expect(first.plan.progressStatuses).toEqual([{ name: "DEV DONE", issues: 1, complete: false }]);

      const r = await applyJiraImport(projectId, file(FULL), { ...choices, doneStatuses: ["DEV DONE"], newSprints: [dates], newPeople: [{ personId, roleId }] });
      expect(r).toEqual({ updated: 0, created: 3, sprints: 1, people: 1, failed: [] });
      expect(await added()).toEqual([
        ["NEW-2", 0.5, "Sprint 7", "Md. Rafi  Ahmed", 1, 4, 0, 1.5],
        ["NEW-3", 0.25, "Sprint 7", null, 0, 0, 0, 1],
        ["NEW-4", 1, null, "Md. Rafi  Ahmed", 0, 0, 0, 1.5],
      ]);
      // The status choice is remembered, so the same file changes nothing.
      const again = await previewJiraImport(projectId, file(FULL), look);
      expect(again.plan).toMatchObject({ updates: [], missingSprints: [], progressStatuses: [{ name: "DEV DONE", complete: true }] });
      expect(again.plan.newIssues.filter((i) => i.add)).toEqual([]);
      expect(again.doneStatuses).toEqual(["DEV DONE"]);
    });

    it("fills in tasks that an earlier import added with titles only", async () => {
      await prisma.wbsTask.createMany({ data: ["NEW-2", "NEW-3", "NEW-4"].map((wbsNumber) => ({ projectId, wbsNumber, title: wbsNumber })) });
      const r = await applyJiraImport(projectId, file(FULL), { ...choices, newSprints: [dates], newPeople: [{ personId, roleId }] });
      expect(r).toMatchObject({ updated: 3, created: 0, failed: [] });
      expect(await added()).toEqual([
        ["NEW-2", 0.5, "Sprint 7", "Md. Rafi  Ahmed", 0.5, 4, 0, 1.5],
        ["NEW-3", 0.25, "Sprint 7", null, 0, 0, 0, 1],
        ["NEW-4", 1, null, "Md. Rafi  Ahmed", 0, 0, 0, 1],
      ]);
    });

    it("keeps every departed task when many leave a started sprint at once", async () => {
      const from = await prisma.sprint.findFirstOrThrow({ where: { projectId, name: "Sprint 6" } });
      await prisma.sprint.update({ where: { id: from.id }, data: { startedAt: new Date() } });
      const keys = Array.from({ length: 12 }, (_, i) => `NEW-${i + 10}`);
      await prisma.wbsTask.createMany({ data: keys.map((wbsNumber) => ({ projectId, wbsNumber, title: wbsNumber, storyPoints: 1, sprintId: from.id })) });
      const r = await applyJiraImport(projectId, file(`Issue key,Summary,Status,Sprint\n${keys.map((k) => `${k},${k},To Do,Sprint 7`).join("\n")}\n`), { ...choices, newSprints: [dates], newPeople: [] });
      expect(r).toMatchObject({ updated: 12, failed: [] });
      const departed = (await prisma.sprint.findUniqueOrThrow({ where: { id: from.id } })).departedTaskSnapshot as unknown[];
      expect(departed).toHaveLength(12);
    });

    it("saves nothing when a role is missing", async () => {
      await expect(applyJiraImport(projectId, file(FULL), { ...choices, newSprints: [dates], newPeople: [{ personId, roleId: "" }] })).rejects.toThrow(/Pick a role/);
      expect(await added()).toEqual([]);
      expect(await sprintNames()).toEqual(["Sprint 6"]);
    });

    it("lets a team member with write access import, but not staff the project or change what counts as complete", async () => {
      const member = await prisma.user.create({ data: { email: `test-jira-member-${stamp}@example.test`, name: "Test member", passwordHash: "", role: "TEAM_MEMBER" } });
      await prisma.projectMembership.create({ data: { userId: member.id, projectId, role: "TEAM_MEMBER", permissions: { create: [{ module: "DELIVERY", access: "WRITE" }] } } });
      sessionUserId = member.id;
      try {
        const p = await previewJiraImport(projectId, file(FULL), { ...look, doneStatuses: ["DEV DONE"], withPeople: [personId] });
        expect(p.canManage).toBe(false);
        expect(p.people.every((x) => x.person === null)).toBe(true);
        expect(p.plan.progressStatuses[0].complete).toBe(false);
        expect(p.plan.newIssues.some((i) => i.set.personId)).toBe(false);
        await expect(applyJiraImport(projectId, file(FULL), { ...choices, newSprints: [], newPeople: [{ personId, roleId }] })).rejects.toThrow(/PM or a Super Admin/);
        await expect(applyJiraImport(projectId, file(FULL), { ...choices, doneStatuses: ["DEV DONE"], newSprints: [], newPeople: [] })).rejects.toThrow(/PM or a Super Admin/);
        expect(await added()).toEqual([]);
        expect((await applyJiraImport(projectId, file(FULL), { ...choices, newSprints: [], newPeople: [] })).created).toBe(3);
      } finally {
        sessionUserId = pmId;
        await prisma.auditLog.deleteMany({ where: { actorId: member.id } });
        await prisma.user.delete({ where: { id: member.id } });
      }
    });

    it("does the same in the live sync, with sprint dates from Jira", async () => {
      vi.stubEnv("INTEGRATION_SECRET_KEY", randomBytes(32).toString("base64"));
      const issue = (key: string, over: Record<string, unknown> = {}) => ({
        key,
        fields: { summary: key, status: { name: "DEV DONE", statusCategory: { name: "In Progress" } }, issuetype: { name: "Task" }, assignee: { displayName: "MD Rafi Ahmed" }, timespent: 7200, cf1: null, cf2: 0.5, cf3: [{ id: 1, name: "Sprint 9", state: "future", startDate: "2026-12-20T03:00:00.000Z", endDate: "2026-12-26T03:00:00.000Z" }], ...over },
      });
      setJiraFetchForTests(async (url) => {
        const path = new URL(url).pathname;
        const body = path.endsWith("/field")
          ? [{ id: "cf1", name: "Story Points" }, { id: "cf2", name: "Story point estimate" }, { id: "cf3", name: "Sprint" }]
          : { issues: [issue("NEW-1", { issuetype: { name: "Epic" } }), issue("NEW-2"), issue("NEW-3", { assignee: { displayName: "Nobody Here" } })], isLast: true };
        return new Response(JSON.stringify(body), { status: 200 });
      });
      try {
        await prisma.projectEngagement.create({ data: { projectId, personId, roleOnProject: "Dev" } });
        const row = await prisma.projectIntegration.create({
          data: { projectId, kind: "JIRA", enabled: true, secret: encryptSecret(randomBytes(12).toString("hex")), config: { deployment: "cloud", baseUrl: "https://jira.example.test", email: "pm@example.test", projectKey: "NEW", createTasks: true, doneStatuses: ["Dev Done"] } },
        });
        const r = await syncJiraProject(row, "test");
        expect(r.status).toBe("SUCCESS");
        expect(r.message).toMatch(/Nobody Here/);
        expect(await added()).toEqual([
          ["NEW-2", 0.5, "Sprint 9", "Md. Rafi  Ahmed", 1, 2, 0, 1.5],
          ["NEW-3", 0.5, "Sprint 9", null, 1, 2, 0, 1],
        ]);
        const again = await syncJiraProject(await prisma.projectIntegration.findUniqueOrThrow({ where: { id: row.id } }), "test");
        expect(again.changes).toBe(0);
      } finally {
        setJiraFetchForTests(undefined);
        vi.unstubAllEnvs();
      }
    });
  });
});
