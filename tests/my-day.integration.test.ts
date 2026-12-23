// My Work's day page (roadmap P5.2) against a real database: a PM's lists
// hold only their own projects, an Admin's hold everyone's, and a step can
// be snoozed but not marked done.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { countToday, loadMyDay } from "@/lib/my-day";
import { markReminderDone, rescheduleReminder, snoozeReminder, unsnoozeReminder } from "@/app/my-work/actions";
import type { Role } from "@prisma/client";
import { subjectFromOldRole as asRole, type AccessSubject } from "@/lib/access-core";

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
const day = (n: number) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
};
const people: Record<string, AccessSubject & { id: string; email: string; name: string; role: Role; personId: string }> = {};
let a: string, b: string;

/** This test's own things only: the database has other projects. */
async function lists(who: string) {
  const d = await loadMyDay(people[who]);
  const own = (l: { itemText: string; who: string | null; contextLabel: string }[]) => l.filter((i) => i.contextLabel.startsWith("[TEST] Day")).map((i) => (i.who ? `${i.itemText} (${i.who})` : i.itemText)).sort();
  return { today: own(d.today), week: own(d.week), onMe: own(d.onMe), onOthers: own(d.onOthers), snoozed: own(d.snoozed) };
}

beforeAll(async () => {
  for (const [key, role] of [["pmA", "PM"], ["pmB", "PM"], ["tpm", "TPM"], ["client", "CLIENT"], ["mgmt", "PROGRAM_MANAGER"]] as const) {
    const u = await prisma.user.create({ data: { email: `test-day-${key}-${stamp}@example.test`, name: `[TEST] ${key}`, passwordHash: "", role, person: { create: { name: `[TEST] ${key}` } } }, include: { person: true } });
    people[key] = { id: u.id, email: u.email, name: u.name, role, personId: u.person!.id, ...asRole(role) };
  }
  a = (await prisma.project.create({ data: { name: "[TEST] Day A", client: "Museum" } })).id;
  b = (await prisma.project.create({ data: { name: "[TEST] Day B" } })).id;
  await prisma.projectMembership.createMany({ data: [{ userId: people.pmA.id, projectId: a, role: "PM" }, { userId: people.pmB.id, projectId: b, role: "PM" }] });
  await prisma.actionItem.createMany({
    data: [
      { projectId: a, description: "Late", ownerPersonId: people.pmA.personId, dueDate: day(-3) },
      { projectId: a, description: "Unowned", dueDate: day(0) },
      { projectId: a, description: "Soon", ownerPersonId: people.pmA.personId, dueDate: day(5) },
      { projectId: a, description: "Theirs", ownerPersonId: people.pmB.personId, dueDate: day(-1) },
      { projectId: b, description: "Other project", ownerPersonId: people.pmB.personId, dueDate: day(0) },
    ],
  });
  await prisma.changeRequest.create({ data: { projectId: a, crCode: "CR-01", title: "Map", clientSignoff: "Signed" } });
  await prisma.milestone.create({ data: { projectId: a, name: "Beta", status: "COMPLETED", actualDate: day(-4), payment: { create: { paymentPct: 20 } } } });
  await prisma.milestone.create({ data: { projectId: a, name: "Internal", status: "COMPLETED", actualDate: day(-4) } });
  await prisma.release.create({ data: { projectId: a, version: "1.0", name: "One", type: "UAT", deploymentStatus: "Deployed", releaseDate: day(-2) } });
  await prisma.riskItem.create({ data: { projectId: a, description: "No devices", escalatedAt: day(-1), escalatedBy: "[TEST] pmA" } });
  await prisma.dependencyItem.create({ data: { projectId: a, description: "Logo", responsible: "Museum", priority: "Low", expectedDate: day(7) } });
});
afterAll(async () => {
  const userIds = Object.values(people).map((p) => p.id);
  await prisma.auditLog.deleteMany({ where: { OR: [{ projectId: { in: [a, b] } }, { actorId: { in: userIds } }] } });
  await prisma.project.deleteMany({ where: { id: { in: [a, b] } } });
  await prisma.person.deleteMany({ where: { id: { in: Object.values(people).map((p) => p.personId) } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

describe("My Work's day page", () => {
  it("sorts a PM's own projects into the four lists", async () => {
    expect(await lists("pmA")).toEqual({
      today: ["Late", "Unowned"],
      week: ["Soon"],
      onMe: ["Approve or reject CR-01: Map"],
      onOthers: ["Logo (Museum)", "No devices (Super Admin or Admin)", 'Sign off UAT for release 1.0 (One) (Museum)', 'Sign off milestone "Beta" (Museum)', "Theirs ([TEST] pmB)"],
      snoozed: [],
    });
  });
  it("shows another PM only their own project", async () => {
    expect(await lists("pmB")).toEqual({ today: ["Other project"], week: [], onMe: [], onOthers: [], snoozed: [] });
  });
  it("shows an Admin everyone's, with the PM's escalation waiting for them", async () => {
    const d = await lists("tpm");
    expect(d.onMe).toEqual(["No devices"]);
    expect(d.today).toEqual([]);
    expect(d.onOthers).toEqual(expect.arrayContaining(["Late ([TEST] pmA)", "Unowned ([TEST] pmA)", "Approve or reject CR-01: Map ([TEST] pmA)", "Other project ([TEST] pmB)"]));
  });
  it("counts Today for the badge, and nothing for a client or Management", async () => {
    expect(await countToday(people.pmA)).toBe(2);
    expect([await countToday(people.client), await countToday(people.mgmt)]).toEqual([0, 0]);
  });
  it("snoozes a step for one person, and never marks it done", async () => {
    const cr = await prisma.changeRequest.findFirstOrThrow({ where: { projectId: a } });
    current = people.pmA.id;
    await expect(markReminderDone("CR_DECISION", cr.id)).rejects.toThrow(/can't be marked done/);
    await expect(rescheduleReminder("CR_DECISION", cr.id, "2099-01-01")).rejects.toThrow(/only be snoozed/);
    await expect(snoozeReminder("NOPE", cr.id, "2099-01-01")).rejects.toThrow(/Unknown/);
    const d = day(3);
    await snoozeReminder("CR_DECISION", cr.id, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    expect(await lists("pmA")).toMatchObject({ onMe: [], snoozed: ["Approve or reject CR-01: Map"] });
    expect((await lists("tpm")).onOthers).toContain("Approve or reject CR-01: Map ([TEST] pmA)");
    await unsnoozeReminder("CR_DECISION", cr.id);
    // The client changes nothing here; the PM approves, and the next step takes its place.
    await prisma.changeRequest.update({ where: { id: cr.id }, data: { status: "Approved" } });
    expect((await lists("pmA")).onMe).toEqual(["Update the WBS for CR-01: Map"]);
  });
});
