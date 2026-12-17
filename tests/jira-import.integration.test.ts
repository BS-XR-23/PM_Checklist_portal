// The Jira file import end to end on a real database, through its two server
// actions: the preview saves nothing, missing sprints are created with the
// dates given, and titles and hours follow the options.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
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

const file = () => {
  const fd = new FormData();
  const csv = "Issue key,Summary,Status,Time Spent,Sprint\nAPP-1,New title,Done,,Sprint 7\nAPP-2,Same,In Progress,7200,Sprint 7\nAPP-3,Brand new,To Do,,Sprint 8\n";
  fd.set("file", new Blob([csv], { type: "text/csv" }), "jira.csv");
  return fd;
};
const dates = { name: "sprint 7", startDate: "2026-12-20", endDate: "2027-01-02" };

describe("Jira file import", () => {
  let projectId: string;
  let pmId: string;
  let outsiderId: string;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash("test-password-not-used", 4);
    const user = (n: string) => prisma.user.create({ data: { email: `test-jira-${n}-${Date.now()}@example.test`, name: `Test ${n}`, passwordHash, role: "PM" } });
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
    const plain = await previewJiraImport(projectId, file(), { titles: true, withSprints: [] });
    expect(plain.missingSprints).toEqual([{ name: "Sprint 7", tasks: 2 }]);
    expect(plain.updates.flatMap((u) => u.changes).some((c) => c.field === "sprint")).toBe(false);

    const ticked = await previewJiraImport(projectId, file(), { titles: true, withSprints: ["Sprint 7"] });
    expect(ticked.missingSprints).toEqual([{ name: "Sprint 7", tasks: 2 }]); // still listed, so it can be unticked
    expect(ticked.updates.flatMap((u) => u.changes).filter((c) => c.field === "sprint").map((c) => [c.from, c.to])).toEqual([["Sprint 6", "Sprint 7"], ["Backlog", "Sprint 7"]]);

    expect(await tasks()).toEqual(before);
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  it("creates the sprint as a draft, moves its tasks, updates titles and keeps hours Jira doesn't have", async () => {
    const r = await applyJiraImport(projectId, file(), { createNew: true, titles: true, newSprints: [dates] });
    expect(r).toEqual({ updated: 2, created: 1, sprints: 1, failed: [] });
    const sprint = await prisma.sprint.findFirstOrThrow({ where: { projectId, name: "Sprint 7" } });
    expect([toDateInputValue(sprint.startDate), toDateInputValue(sprint.endDate), sprint.startedAt]).toEqual(["2026-12-20", "2027-01-02", null]);
    expect((await tasks()).map((t) => [t.wbsNumber, t.title, t.sprint?.name ?? null, t.pctComplete, t.actualHours])).toEqual([
      ["APP-1", "New title", "Sprint 7", 1, 12],
      ["APP-2", "Same", "Sprint 7", 0.5, 2],
      ["APP-3", "Brand new", null, 0, 0],
    ]);
    // The same file again finds only the task it added, whose sprint is still missing.
    const again = await previewJiraImport(projectId, file(), { titles: true, withSprints: [] });
    expect(again).toMatchObject({ updates: [], newIssues: [], missingSprints: [{ name: "Sprint 8", tasks: 1 }] });
  });

  it("leaves titles and sprints alone when they aren't ticked", async () => {
    await applyJiraImport(projectId, file(), { createNew: false, titles: false, newSprints: [] });
    expect((await tasks()).map((t) => [t.title, t.sprint?.name ?? null])).toEqual([["Old title", "Sprint 6"], ["Same", null]]);
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  it("saves nothing when a date is wrong, and ignores sprints the file doesn't mention", async () => {
    const before = await tasks();
    await expect(applyJiraImport(projectId, file(), { createNew: true, titles: true, newSprints: [{ ...dates, endDate: "2026-12-01" }] })).rejects.toThrow(/ends before/);
    expect(await tasks()).toEqual(before);
    const r = await applyJiraImport(projectId, file(), { createNew: false, titles: false, newSprints: [{ ...dates, name: "Made up" }, { ...dates, name: "Sprint 6" }] });
    expect(r.sprints).toBe(0);
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });

  it("refuses someone who isn't on the project", async () => {
    sessionUserId = outsiderId;
    await expect(previewJiraImport(projectId, file(), { titles: true, withSprints: [] })).rejects.toThrow();
    await expect(applyJiraImport(projectId, file(), { createNew: true, titles: true, newSprints: [dates] })).rejects.toThrow();
    expect(await sprintNames()).toEqual(["Sprint 6"]);
  });
});
