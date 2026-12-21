// Lessons learned (roadmap P5.6) against a real database: only a project's PM
// or a Super Admin changes its lessons, an internal one never reaches the
// closing report, and a new project is offered lessons from similar ones.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { addLesson, deleteLesson, updateLesson } from "@/app/projects/[projectId]/reports/lesson-actions";
import { loadSuggestedLessons } from "@/lib/lessons";
import { buildClosingReportData } from "@/lib/closing-report-service";
import { closingReportBody } from "@/lib/closing-report";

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
let current: string | null = null;
vi.mock("next-auth", () => ({ getServerSession: () => Promise.resolve(current ? { user: { id: current } } : null) }));

const stamp = Date.now();
const type = "VR";
const technology = `Testware${"abcdefghij"[stamp % 10]}`;
const users: Record<string, string> = {};
let a: string, b: string;
const input = { text: "Submit to the store early", tags: ["PROCESS"], internal: false };
const lessons = () => prisma.lesson.findMany({ where: { projectId: a }, orderBy: { createdAt: "asc" } });

beforeAll(async () => {
  for (const [key, role] of [["pmA", "PM"], ["pmB", "PM"], ["tpm", "TPM"], ["mgmt", "PROGRAM_MANAGER"], ["team", "TEAM_MEMBER"], ["client", "CLIENT"]] as const) {
    users[key] = (await prisma.user.create({ data: { email: `test-lessons-${key}-${stamp}@example.test`, name: `[TEST] ${key}`, passwordHash: "", role } })).id;
  }
  const data = { projectType: type, technology, pmPlan: { create: {} } };
  a = (await prisma.project.create({ data: { name: "[TEST] Lessons A", ...data } })).id;
  b = (await prisma.project.create({ data: { name: "[TEST] Lessons B", ...data } })).id;
  for (const [userId, projectId, role] of [[users.pmA, a, "PM"], [users.pmB, b, "PM"], [users.pmB, a, "TEAM_MEMBER"]] as const) await prisma.projectMembership.create({ data: { userId, projectId, role } });
  for (const [key, role] of [["team", "TEAM_MEMBER"], ["client", "CLIENT"]] as const)
    await prisma.projectMembership.create({ data: { userId: users[key], projectId: a, role, permissions: { create: { module: "PM_CHECKLIST", access: "WRITE" } } } });
});
afterAll(async () => {
  await prisma.auditLog.deleteMany({ where: { projectId: { in: [a, b] } } });
  await prisma.project.deleteMany({ where: { id: { in: [a, b] } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  expect(await prisma.lesson.count({ where: { projectId: { in: [a, b] } } })).toBe(0);
  await prisma.$disconnect();
});

describe("lessons", () => {
  it("lets the project's PM add and change them", async () => {
    current = users.pmA;
    await addLesson(a, input);
    await addLesson(a, { text: "The sponsor was hard to reach", tags: ["CLIENT"], internal: true });
    const [first] = await lessons();
    await updateLesson(a, first.id, { ...input, tags: ["TECHNICAL", "PROCESS"] });
    expect((await lessons()).map((l) => [l.text, l.tags, l.createdBy])).toEqual([
      ["Submit to the store early", ["TECHNICAL", "PROCESS"], "[TEST] pmA"],
      ["The sponsor was hard to reach", ["CLIENT"], "[TEST] pmA"],
    ]);
    await expect(addLesson(a, { ...input, tags: [] })).rejects.toThrow("tag");
  });

  it("refuses everyone else, whatever access they have to the project", async () => {
    const [first] = await lessons();
    for (const who of ["pmB", "tpm", "mgmt", "team", "client"]) {
      current = users[who];
      await expect(addLesson(a, input), who).rejects.toThrow();
      await expect(updateLesson(a, first.id, input), who).rejects.toThrow();
      await expect(deleteLesson(a, first.id), who).rejects.toThrow();
    }
    // Through a project they do run, with another project's lesson id.
    current = users.pmB;
    await expect(updateLesson(b, first.id, input)).rejects.toThrow("deleted");
    await expect(deleteLesson(b, first.id)).rejects.toThrow("deleted");
    expect(await lessons()).toHaveLength(2);
  });

  it("keeps an internal lesson out of the closing report", async () => {
    const data = await buildClosingReportData(a);
    expect(data.lessons).toEqual([{ text: "Submit to the store early", tags: "Technical, Process" }]);
    expect(data.internalLessons).toBe(1);
    expect(JSON.stringify(data) + closingReportBody(data)).not.toContain("sponsor was hard");
  });

  it("suggests them to a similar new project's PM only", async () => {
    current = users.pmB;
    const got = await loadSuggestedLessons(b);
    expect(got?.lessons.filter((l) => l.projectName === "[TEST] Lessons A")).toHaveLength(2);
    expect(got?.lessons[0].why).toContain(`uses ${technology}`);
    expect(await loadSuggestedLessons(a)).toBeNull(); // only a Team member there
    current = users.tpm;
    expect(await loadSuggestedLessons(b)).toBeNull();
    current = users.pmB;
    await prisma.project.update({ where: { id: a }, data: { deletedAt: new Date() } });
    expect((await loadSuggestedLessons(b))?.lessons.some((l) => l.projectName === "[TEST] Lessons A") ?? false).toBe(false);
    await prisma.project.update({ where: { id: a }, data: { deletedAt: null } });
  });

  it("deletes one", async () => {
    current = users.pmA;
    const [first] = await lessons();
    await deleteLesson(a, first.id);
    expect(await lessons()).toHaveLength(1);
  });
});
