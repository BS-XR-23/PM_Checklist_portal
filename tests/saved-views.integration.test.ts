// Saved views (roadmap P5.3) against a real database: each person only ever
// reaches their own, on lists they can open. Creates and removes its own rows.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { STANDARD_VIEWS } from "@/lib/saved-views-core";
import { deleteView, saveView, setOpeningView } from "@/components/saved-views/actions";
import { loadSavedViews } from "@/lib/saved-views";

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
const users: Record<string, string> = {};
let a: string, b: string;
const risks = STANDARD_VIEWS.risks;
const high = { ...risks, level: "high" };
const names = async (who: string, list: "tasks" | "risks" | "presales" | "people", project: string | null) => (await loadSavedViews(users[who], list, project)).map((v) => v.name + (v.isDefault ? "*" : ""));
const id = (r: Awaited<ReturnType<typeof saveView>>) => {
  if (!r.ok) throw new Error(r.error);
  return r.id;
};

beforeAll(async () => {
  for (const [key, role] of [["pm", "PM"], ["other", "PM"], ["mgmt", "PROGRAM_MANAGER"], ["client", "CLIENT"]] as const) {
    users[key] = (await prisma.user.create({ data: { email: `test-views-${key}-${stamp}@example.test`, name: `[TEST] ${key}`, passwordHash: "x", role } })).id;
  }
  a = (await prisma.project.create({ data: { name: "[TEST] Views A" } })).id;
  b = (await prisma.project.create({ data: { name: "[TEST] Views B" } })).id;
  for (const projectId of [a, b]) for (const key of ["pm", "other"]) await prisma.projectMembership.create({ data: { userId: users[key], projectId, role: "PM" } });
  await prisma.projectMembership.create({ data: { userId: users.client, projectId: a, role: "CLIENT", permissions: { create: { module: "RISK_REGISTER", access: "NONE" } } } });
});
afterAll(async () => {
  await prisma.project.deleteMany({ where: { id: { in: [a, b] } } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  expect(await prisma.savedView.count({ where: { userId: { in: Object.values(users) } } })).toBe(0);
  await prisma.$disconnect();
});

describe("saved views", () => {
  it("shows a general view on every project, and one with a person only on its own", async () => {
    current = users.pm;
    id(await saveView("risks", a, { name: "High", state: high }));
    id(await saveView("risks", a, { name: "Mine", state: { ...risks, owner: "person1" } }));
    expect(await names("pm", "risks", a)).toEqual(["High", "Mine"]);
    expect(await names("pm", "risks", b)).toEqual(["High"]);
    expect(await names("other", "risks", a)).toEqual([]);
    expect(await names("pm", "tasks", a)).toEqual([]);
  });

  it("asks before replacing a view with the same name", async () => {
    const again = await saveView("risks", a, { name: " high ", state: risks });
    expect(again).toMatchObject({ ok: false, nameTaken: true });
    id(await saveView("risks", a, { name: "High", state: { ...high, search: "vendor" }, replace: true }));
    const [view] = await loadSavedViews(users.pm, "risks", a);
    expect(view.state).toEqual({ ...high, search: "vendor" });
    expect(await saveView("risks", a, { name: " ", state: risks })).toMatchObject({ ok: false });
  });

  it("doesn't make two of the same name from two saves at once", async () => {
    const results = await Promise.all([1, 2, 3].map(() => saveView("people", null, { name: "Twice", state: {} })));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await names("pm", "people", null)).toEqual(["Twice"]);
  });

  it("has one opening view per place", async () => {
    const [high, mine] = await loadSavedViews(users.pm, "risks", a);
    await setOpeningView("risks", a, high.id, true);
    expect(await names("pm", "risks", a)).toEqual(["High*", "Mine"]);
    // This project's own takes over here, not on the other project.
    await setOpeningView("risks", a, mine.id, true);
    expect(await names("pm", "risks", b)).toEqual(["High*"]);
    // Choosing the general one here takes over from it again.
    await setOpeningView("risks", a, high.id, true);
    expect(await names("pm", "risks", a)).toEqual(["High*", "Mine"]);
    await setOpeningView("risks", a, high.id, false);
    expect(await names("pm", "risks", a)).toEqual(["High", "Mine"]);
  });

  it("leaves one opening view when a replaced view moves to one project", async () => {
    const [high, mine] = await loadSavedViews(users.pm, "risks", a);
    await setOpeningView("risks", a, high.id, true);
    await setOpeningView("risks", a, mine.id, true);
    id(await saveView("risks", a, { name: "High", state: { ...risks, owner: "person2" }, replace: true }));
    expect(await names("pm", "risks", a)).toEqual(["High*", "Mine"]);
    expect(await names("pm", "risks", b)).toEqual([]);
  });

  it("never touches someone else's view", async () => {
    const [view] = await loadSavedViews(users.pm, "risks", a);
    current = users.other;
    await deleteView("risks", a, view.id);
    await setOpeningView("risks", a, view.id, false);
    expect(await names("pm", "risks", a)).toEqual(["High*", "Mine"]);
    id(await saveView("risks", a, { name: "High", state: risks, replace: true }));
    expect((await loadSavedViews(users.pm, "risks", a))[0].state.owner).toBe("person2");
  });

  it("is only for lists the person can open", async () => {
    current = users.client;
    await expect(saveView("risks", a, { name: "x", state: {} })).rejects.toThrow("NOT_FOUND");
    await expect(saveView("tasks", b, { name: "x", state: {} })).rejects.toThrow("NOT_FOUND");
    await expect(saveView("presales", null, { name: "x", state: {} })).rejects.toThrow();
    await expect(saveView("people", null, { name: "x", state: {} })).rejects.toThrow();
    await expect(saveView("projects" as never, null, { name: "x", state: {} })).rejects.toThrow("No such list.");
    await expect(saveView("risks", null, { name: "x", state: {} })).rejects.toThrow();
    current = null;
    await expect(saveView("people", null, { name: "x", state: {} })).rejects.toThrow("REDIRECT:/login");
    // A read-only role still has its own views.
    current = users.mgmt;
    id(await saveView("tasks", a, { name: "Backlog", state: { ...STANDARD_VIEWS.tasks, sprint: "none" } }));
    expect(await names("mgmt", "tasks", b)).toEqual(["Backlog"]);
  });

  it("deletes, and stops at 30 on a list", async () => {
    current = users.other;
    await prisma.savedView.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ userId: users.other, list: "people", name: `v${i}`, state: {} })) });
    expect(await saveView("people", null, { name: "one more", state: {} })).toMatchObject({ ok: false });
    const [first] = await loadSavedViews(users.other, "people");
    await deleteView("people", null, first.id);
    id(await saveView("people", null, { name: "one more", state: {} }));
  });
});
