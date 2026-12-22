// "Draft from a brief" on the PM Plan's Charter (plan section 8), against a
// real database — same mocking as cr-impact-ai.integration.test.ts. Saving
// fills, adds below or replaces each field against the stored text, cleans
// the HTML, and is only for the project's PM (and Super Admin) while the
// AI assistant is on.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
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

let currentSessionUserId: string | null = null;
vi.mock("next-auth", () => ({
  getServerSession: () => Promise.resolve(currentSessionUserId ? { user: { id: currentSessionUserId } } : null),
}));
const actAs = (userId: string | null) => {
  currentSessionUserId = userId;
};

describe("Charter draft from a brief", () => {
  const stamp = Date.now();
  let project: { id: string };
  let plan: { id: string };
  let pmUser: { id: string };
  let staffedPmUser: { id: string };
  let adminUser: { id: string };

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] Charter AI", contractValue: 40000 } });
    plan = await prisma.pMPlan.create({
      data: { projectId: project.id, charterScopeIn: "<ul><li>Guide selection</li></ul>", charterBudget: "USD 40,000", charterTimeline: "Jan to Jun" },
    });
    const mk = (tag: string, role: "PM" | "ADMIN") =>
      prisma.user.create({ data: { email: `test-charterai-${tag}-${stamp}@example.test`, name: `[TEST] ${tag}`, passwordHash: "", role } });
    pmUser = await mk("pm", "PM");
    staffedPmUser = await mk("staffed-pm", "PM");
    adminUser = await mk("admin", "ADMIN");
    await prisma.projectMembership.create({ data: { userId: pmUser.id, projectId: project.id, role: "PM" } });
    await prisma.projectMembership.create({
      data: {
        userId: staffedPmUser.id,
        projectId: project.id,
        role: "TEAM_MEMBER",
        permissions: { create: [{ module: "DASHBOARD", access: "READ_FULL" }, { module: "PM_PLAN", access: "WRITE" }] },
      },
    });
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await prisma.auditLog.deleteMany({ where: { projectId: project.id } });
    await prisma.pMPlan.deleteMany({ where: { projectId: project.id } });
    await prisma.projectMembership.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.deleteMany({ where: { id: { in: [pmUser.id, staffedPmUser.id, adminUser.id] } } });
  });

  const load = () => prisma.pMPlan.findUniqueOrThrow({ where: { id: plan.id } });

  it("fills an empty field, adds below what's written, and leaves the other fields alone", async () => {
    const { applyCharterDraft } = await import("@/app/projects/[projectId]/pm-plan/pmplan-actions");
    actAs(pmUser.id);
    const n = await applyCharterDraft(project.id, [
      { field: "charterObjective", html: "<p>Build a VR tour of the dinosaur hall.</p>", mode: "replace" },
      { field: "charterScopeIn", html: "<ul><li>Short quiz</li></ul>", mode: "add" },
    ]);
    expect(n).toBe(2);
    const saved = await load();
    expect(saved.charterObjective).toBe("<p>Build a VR tour of the dinosaur hall.</p>");
    expect(saved.charterScopeIn).toBe("<ul><li>Guide selection</li></ul><ul><li>Short quiz</li></ul>");
    expect(saved.charterBudget).toBe("USD 40,000");
    expect(saved.charterTimeline).toBe("Jan to Jun");
    expect(saved.charterScopeOut).toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { projectId: project.id, entityType: "PMPlan" }, orderBy: { createdAt: "desc" } });
    expect(audit?.summary).toBe("Saved an AI charter draft: Objective, Scope (In)");
  });

  it("replaces what's written, and strips anything but the rich-text tags", async () => {
    const { applyCharterDraft } = await import("@/app/projects/[projectId]/pm-plan/pmplan-actions");
    actAs(adminUser.id);
    await applyCharterDraft(project.id, [{ field: "charterScopeIn", html: '<ul><li onclick="x()">Six exhibits<script>alert(1)</script></li></ul><img src=x>', mode: "replace" }]);
    expect((await load()).charterScopeIn).toBe("<ul><li>Six exhibits</li></ul>");
  });

  it("refuses fields the AI doesn't draft, unknown modes, and an empty draft, changing nothing", async () => {
    const { applyCharterDraft } = await import("@/app/projects/[projectId]/pm-plan/pmplan-actions");
    actAs(pmUser.id);
    const before = await load();
    await expect(applyCharterDraft(project.id, [{ field: "charterBudget", html: "<p>USD 1</p>", mode: "replace" }])).rejects.toThrow(/isn't a charter field/);
    await expect(applyCharterDraft(project.id, [{ field: "projectId", html: "<p>x</p>", mode: "replace" }])).rejects.toThrow(/isn't a charter field/);
    await expect(applyCharterDraft(project.id, [{ field: "charterScopeOut", html: "<p>x</p>", mode: "overwrite" }])).rejects.toThrow(/replaces or adds/);
    await expect(applyCharterDraft(project.id, [])).rejects.toThrow(/Tick at least one line/);
    await expect(applyCharterDraft(project.id, [{ field: "charterScopeOut", html: "<p> </p><script>x</script>", mode: "replace" }])).rejects.toThrow(/Tick at least one line/);
    const after = await load();
    expect(after.charterScopeOut).toBe(before.charterScopeOut);
    expect(after.charterBudget).toBe("USD 40,000");
  });

  it("refuses a PM who is only a Team member here, and everyone while the assistant is off", async () => {
    const { applyCharterDraft } = await import("@/app/projects/[projectId]/pm-plan/pmplan-actions");
    const part = [{ field: "charterAssumptions", html: "<ul><li>Scans by April</li></ul>", mode: "replace" }];
    actAs(staffedPmUser.id);
    await expect(applyCharterDraft(project.id, part)).rejects.toThrow(/AI assistant isn't available/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "");
    actAs(pmUser.id);
    await expect(applyCharterDraft(project.id, part)).rejects.toThrow(/AI assistant isn't available/);
    vi.stubEnv("AI_ASSISTANT_ENABLED", "true");
    actAs(null);
    await expect(applyCharterDraft(project.id, part)).rejects.toThrow();
    expect((await load()).charterAssumptions).toBeNull();
  });
});
