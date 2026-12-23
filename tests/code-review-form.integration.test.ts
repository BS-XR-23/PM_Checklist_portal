// Code reviews filled in on the portal's form, against a database: saving,
// editing (and which action items an edit reopens), moving to another pull
// request, the Excel copy, and who may do what. Same mocking as
// tests/code-reviews.integration.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { STANDARD_CHECKS, parseCodeReview, type ReviewForm } from "@/lib/code-review-core";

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

const stamp = Date.now();
const author = `[TEST] Form author ${stamp}`;
function form(pullRequest: string, failed: string[], over: Partial<ReviewForm> = {}): ReviewForm {
  return {
    pullRequest,
    branch: "feature/quiz",
    author,
    reviewers: "Lead Two",
    reviewType: "Final",
    reviewedOn: "2026-12-20",
    checks: STANDARD_CHECKS.map((c) => ({ key: c.key, value: failed.includes(c.key) ? "NO" : c.required ? "YES" : "", comment: failed.includes(c.key) ? `Why ${c.key} failed` : "" })),
    ...over,
  };
}

describe("code reviews filled in on the portal", () => {
  const users: Record<"pm" | "team" | "writer" | "client", string> = { pm: "", team: "", writer: "", client: "" };
  let projectId = "";
  const people: string[] = [];
  const as = (who: keyof typeof users) => (currentSessionUserId = users[who]);
  const actions = () => import("@/app/projects/[projectId]/delivery/code-reviews/code-review-actions");
  const items = () => prisma.actionItem.findMany({ where: { projectId, autoKey: { startsWith: "code-review:" } }, orderBy: { order: "asc" } });
  const review = () => prisma.codeReview.findFirstOrThrow({ where: { projectId }, orderBy: { createdAt: "desc" } });

  beforeAll(async () => {
    const { DEFAULT_CLIENT_PERMISSIONS, staffingPermissions } = await import("@/lib/rbac-core");
    projectId = (await prisma.project.create({ data: { name: "[TEST] Code review form" } })).id;
    const add = async (key: keyof typeof users, role: "PM" | "TEAM_MEMBER" | "CLIENT", permissions: ReturnType<typeof staffingPermissions>) => {
      const u = await prisma.user.create({ data: { email: `test-crf-${key}-${stamp}@example.test`, name: `[TEST] crf ${key}`, passwordHash: "", role } });
      users[key] = u.id;
      await prisma.projectMembership.create({ data: { userId: u.id, projectId, role, permissions: { create: permissions } } });
    };
    await add("pm", "PM", []);
    await add("team", "TEAM_MEMBER", staffingPermissions([]));
    // A tech lead the PM gave write access to Delivery.
    await add("writer", "TEAM_MEMBER", staffingPermissions([]).map((p) => (p.module === "DELIVERY" ? { ...p, access: "WRITE" as const } : p)));
    await add("client", "CLIENT", DEFAULT_CLIENT_PERMISSIONS.map((p) => (p.module === "DELIVERY" ? { ...p, access: "WRITE" as const } : p)));
    people.push((await prisma.person.create({ data: { name: author } })).id);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { projectId } });
    await prisma.project.delete({ where: { id: projectId } });
    await prisma.person.deleteMany({ where: { id: { in: people } } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
    await prisma.$disconnect();
  });

  it("checks the form without saving, and names what's missing", async () => {
    as("writer");
    const { previewCodeReviewForm } = await actions();
    const p = await previewCodeReviewForm(projectId, form("#7", ["errors"]));
    expect(p).toMatchObject({ label: "#7", replaces: null, flags: [] });
    expect(p.failed.map((c) => c.key)).toEqual(["errors"]);
    await expect(previewCodeReviewForm(projectId, form("#7", [], { reviewers: "" }))).rejects.toThrow(/at least one reviewer/);
    expect(await prisma.codeReview.count({ where: { projectId } })).toBe(0);
  });

  it("only lets the project's own team with write access to Delivery fill one in", async () => {
    const { fillCodeReview, previewCodeReviewForm } = await actions();
    as("team");
    await expect(fillCodeReview(projectId, form("#7", []), null)).rejects.toThrow(/permission/);
    // Guests only read (step 2a): the client's Write row on Delivery doesn't count.
    as("client");
    await expect(fillCodeReview(projectId, form("#7", []), null)).rejects.toThrow(/permission/);
    await expect(previewCodeReviewForm(projectId, form("#7", []))).rejects.toThrow(/permission/);
    expect(await prisma.codeReview.count({ where: { projectId } })).toBe(0);
  });

  it("saves without a file, raises the same action items as an upload, and audits it", async () => {
    as("writer");
    const { fillCodeReview } = await actions();
    expect(await fillCodeReview(projectId, form("#7", ["errors", "dry", "tagging"]), null)).toEqual({ raised: 2, closed: 0 });
    const r = await review();
    expect(r).toMatchObject({ fileId: null, prKey: "#7", participants: `Author: ${author}; Reviewers: Lead Two`, reviewType: "Final", uploadedBy: "[TEST] crf writer" });
    expect((await items()).map((i) => [i.description, i.status, i.ownerPersonId])).toEqual([
      ["Fix from the code review of #7: No repeated code", "Open", people[0]],
      ["Fix from the code review of #7: Errors handled and logged", "Open", people[0]],
    ]);
    expect(await prisma.evidenceFile.count({ where: { projectId } })).toBe(0);
    const audit = await prisma.auditLog.findFirst({ where: { projectId, entityType: "CodeReview" }, orderBy: { createdAt: "desc" } });
    expect(audit?.summary).toBe("Filled in the code review of #7: 2 Required checks failed, 2 action items raised");
  });

  it("edits in place: fixed checks close, a manually closed item stays closed unless the edit newly fails it", async () => {
    as("writer");
    const { editCodeReview } = await actions();
    const r = await review();
    // Someone marks the "No repeated code" item Done without a new review.
    const dry = (await items())[0];
    await prisma.actionItem.update({ where: { id: dry.id }, data: { status: "Done" } });

    // A comment-only edit: "dry" still fails, but its Done item isn't reopened.
    expect(await editCodeReview(r.id, form("#7", ["errors", "dry"], { reviewType: "Draft" }))).toEqual({ raised: 0, closed: 0 });
    expect((await items()).map((i) => i.status)).toEqual(["Done", "Open"]);

    // Errors fixed, performance newly failed: one closes, one is raised.
    expect(await editCodeReview(r.id, form("#7", ["dry", "performance"]))).toEqual({ raised: 1, closed: 1 });
    expect((await items()).map((i) => [i.description.replace(/^.*: /, ""), i.status])).toEqual([
      ["No repeated code", "Done"],
      ["Errors handled and logged", "Done"],
      ["Performance", "Open"],
    ]);

    // Errors fails again in an edit: newly failed, so its item reopens.
    expect(await editCodeReview(r.id, form("#7", ["dry", "performance", "errors"]))).toEqual({ raised: 1, closed: 0 });
    expect((await items())[1]).toMatchObject({ status: "Open" });
    expect((await items())[1].notes).toContain("Failed again in the edited review of 20 Dec 2026.");
    expect(await prisma.codeReview.count({ where: { projectId } })).toBe(1);
    const audit = await prisma.auditLog.findFirst({ where: { projectId, entityType: "CodeReview", action: "update" }, orderBy: { createdAt: "desc" } });
    expect(audit?.summary).toMatch(/^Edited the code review of #7: 3 Required checks failed/);
  });

  it("moves the review to another pull request: the old one's items close", async () => {
    as("pm");
    const { editCodeReview } = await actions();
    const r = await review();
    expect(await editCodeReview(r.id, form("#8", ["errors"]))).toEqual({ raised: 1, closed: 2 });
    const list = await items();
    expect(list.filter((i) => i.autoKey!.startsWith("code-review:#7:")).every((i) => i.status === "Done")).toBe(true);
    expect(list.filter((i) => i.autoKey!.startsWith("code-review:#8:")).map((i) => i.status)).toEqual(["Open"]);
    expect((await review()).prKey).toBe("#8");
  });

  it("refuses to edit an uploaded review, and someone without write access", async () => {
    const { editCodeReview } = await actions();
    const r = await review();
    as("team");
    await expect(editCodeReview(r.id, form("#8", []))).rejects.toThrow(/permission/);
    as("pm");
    const file = await prisma.evidenceFile.create({ data: { projectId, fileName: "review.xlsx", contentType: "application/octet-stream", size: 1, storage: "db", bytes: Buffer.from("x"), uploadedBy: "t" } });
    await prisma.codeReview.update({ where: { id: r.id }, data: { fileId: file.id } });
    await expect(editCodeReview(r.id, form("#8", []))).rejects.toThrow(/uploaded sheet/);
    await prisma.codeReview.update({ where: { id: r.id }, data: { fileId: null } });
    await prisma.evidenceFile.delete({ where: { id: file.id } });
  });

  it("downloads as the BS23 sheet filled in, for the team only", async () => {
    const { GET } = await import("@/app/api/projects/[projectId]/code-reviews/[reviewId]/excel/route");
    const r = await review();
    const get = () => GET(new Request("http://localhost"), { params: Promise.resolve({ projectId, reviewId: r.id }) });
    as("team");
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("Code-Review_");
    const parsed = parseCodeReview(Buffer.from(await res.arrayBuffer()));
    expect(parsed).toMatchObject({ projectName: "[TEST] Code review form", pullRequest: "#8", reviewedOn: "2026-12-20", participants: `Author: ${author}; Reviewers: Lead Two` });
    expect(parsed.checks.find((c) => c.key === "errors")).toMatchObject({ answer: "NO", comment: "Why errors failed" });
    as("client");
    expect((await get()).status).toBe(404);
    // Another project's id with this review's id: not found.
    as("pm");
    expect((await GET(new Request("http://localhost"), { params: Promise.resolve({ projectId: "nope", reviewId: r.id }) })).status).toBe(404);
  });
});
