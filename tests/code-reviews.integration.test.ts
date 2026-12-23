// Code reviews against a database: who sees them, their action items over
// several reviews of one pull request, and approving a release with failures.
// Same mocking as tests/stored-files.integration.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { STANDARD_CHECKS } from "@/lib/code-review-core";
import { buildCodeReviewTemplate } from "@/lib/code-review-template";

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

function sheet(pullRequest: string, failed: string[], participants = "Author: Someone Else; Reviewers: Reviewer Two"): FormData {
  const book = XLSX.read(buildCodeReviewTemplate({ projectName: "[TEST] Code reviews", date: "2026-12-20" }));
  const s = book.Sheets[book.SheetNames[0]];
  s.D3 = { t: "s", v: pullRequest };
  s.B4 = { t: "s", v: participants };
  let row = 7;
  for (const c of STANDARD_CHECKS) {
    s[`D${row}`] = { t: "s", v: failed.includes(c.key) ? "NO" : "YES" };
    if (failed.includes(c.key)) s[`E${row}`] = { t: "s", v: `Why ${c.key} failed` };
    row += c.key === "formatting" ? 3 : 1;
  }
  const data = new FormData();
  data.set("file", new File([new Uint8Array(XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer)], "review.xlsx"));
  return data;
}

describe("code reviews", () => {
  const stamp = Date.now();
  const users: Record<"pm" | "team" | "client" | "guest" | "other", string> = { pm: "", team: "", client: "", guest: "", other: "" };
  let projectId = "";
  let otherProjectId = "";
  let releaseId = "";
  const people: string[] = [];
  const as = (who: keyof typeof users) => (currentSessionUserId = users[who]);
  const items = () => prisma.actionItem.findMany({ where: { projectId, autoKey: { startsWith: "code-review:" } }, orderBy: { order: "asc" } });
  const actions = () => import("@/app/projects/[projectId]/delivery/code-reviews/code-review-actions");
  const releaseActions = () => import("@/app/projects/[projectId]/delivery/releases/release-actions");
  const newest = () => prisma.codeReview.findFirstOrThrow({ where: { projectId }, orderBy: { createdAt: "desc" } });

  beforeAll(async () => {
    const { DEFAULT_CLIENT_PERMISSIONS, DEFAULT_LIMITED_PERMISSIONS, staffingPermissions } = await import("@/lib/rbac-core");
    projectId = (await prisma.project.create({ data: { name: "[TEST] Code reviews" } })).id;
    otherProjectId = (await prisma.project.create({ data: { name: "[TEST] Code reviews other" } })).id;
    const add = async (key: keyof typeof users, role: "PM" | "TEAM_MEMBER" | "CLIENT" | "LIMITED", inProject: string, permissions: ReturnType<typeof staffingPermissions>) => {
      const u = await prisma.user.create({ data: { email: `test-cr-${key}-${stamp}@example.test`, name: `[TEST] cr ${key}`, passwordHash: "", role } });
      users[key] = u.id;
      await prisma.projectMembership.create({ data: { userId: u.id, projectId: inProject, role, permissions: { create: permissions } } });
    };
    await add("pm", "PM", projectId, []);
    await add("team", "TEAM_MEMBER", projectId, staffingPermissions([]));
    await add("client", "CLIENT", projectId, DEFAULT_CLIENT_PERMISSIONS);
    await add("guest", "LIMITED", projectId, DEFAULT_LIMITED_PERMISSIONS);
    await add("other", "PM", otherProjectId, []);
    for (const [name, userId] of [["[TEST] cr pm", users.pm], [`[TEST] Writer ${stamp}`, null]] as const) {
      people.push((await prisma.person.create({ data: { name, userId } })).id);
    }
    releaseId = (await prisma.release.create({ data: { projectId, version: "1.0.0", name: "First" } })).id;
  });

  afterAll(async () => {
    for (const id of [projectId, otherProjectId]) {
      await prisma.auditLog.deleteMany({ where: { projectId: id } });
      await prisma.project.delete({ where: { id } });
    }
    await prisma.person.deleteMany({ where: { id: { in: people } } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
    await prisma.$disconnect();
  });

  it("previews without saving", async () => {
    as("pm");
    const { previewCodeReview } = await actions();
    const p = await previewCodeReview(projectId, sheet("#1 Lobby", ["errors"]));
    expect(p).toMatchObject({ label: "#1", replaces: null, flags: [] });
    expect(p.failed.map((c) => c.key)).toEqual(["errors"]);
    expect(await prisma.codeReview.count({ where: { projectId } })).toBe(0);
    expect(await prisma.evidenceFile.count({ where: { projectId } })).toBe(0);
  });

  it("only lets people who can change Delivery upload", async () => {
    const { uploadCodeReview, previewCodeReview } = await actions();
    for (const who of ["team", "client", "guest", "other"] as const) {
      as(who);
      await expect(uploadCodeReview(projectId, sheet("#1", []), null)).rejects.toThrow(/permission/);
      await expect(previewCodeReview(projectId, sheet("#1", []))).rejects.toThrow(/permission/);
    }
  });

  it("raises an action item per failed Required check, closes it when a later review passes, and reopens it", async () => {
    as("pm");
    const { uploadCodeReview, previewCodeReview, deleteCodeReview } = await actions();
    expect(await uploadCodeReview(projectId, sheet("#1 Lobby", ["errors", "readable", "tagging"], `Author: [TEST] writer ${stamp}; Reviewers: R`), null)).toEqual({ raised: 2, closed: 0 });
    let list = await items();
    expect(list.map((i) => [i.description, i.status, i.ownerPersonId])).toEqual([
      ["Fix from the code review of #1: Readable code, naming and length", "Open", people[1]],
      ["Fix from the code review of #1: Errors handled and logged", "Open", people[1]],
    ]);
    expect(list[0].notes).toContain("Why readable failed");

    expect((await previewCodeReview(projectId, sheet("PR 1", []))).replaces).toMatchObject({ by: "[TEST] cr pm" });
    // Another pull request's review leaves them alone.
    expect(await uploadCodeReview(projectId, sheet("#2", []), null)).toEqual({ raised: 0, closed: 0 });
    expect(await uploadCodeReview(projectId, sheet("#1 Lobby again", ["errors"]), null)).toEqual({ raised: 0, closed: 1 });
    list = await items();
    expect(list.map((i) => i.status)).toEqual(["Done", "Open"]);

    expect(await uploadCodeReview(projectId, sheet("#1", ["readable"]), null)).toEqual({ raised: 1, closed: 1 });
    expect((await items()).map((i) => i.status)).toEqual(["Open", "Done"]);

    // Without that review, the one before it counts again. A finished item stays finished.
    await deleteCodeReview((await newest()).id);
    expect((await items()).map((i) => i.status)).toEqual(["Done", "Done"]);
    expect(await prisma.evidenceFile.count({ where: { projectId } })).toBe(3);
  });

  it("falls back to the PM when the author isn't one known person", async () => {
    as("pm");
    await (await actions()).uploadCodeReview(projectId, sheet("#3", ["dry"]), null);
    expect((await items()).find((i) => i.autoKey === "code-review:#3:dry")?.ownerPersonId).toBe(people[0]);
  });

  it("keeps sheets without a pull request or branch apart", async () => {
    as("pm");
    const { uploadCodeReview } = await actions();
    expect((await uploadCodeReview(projectId, sheet("", ["dry"]), null)).raised).toBe(1);
    expect(await uploadCodeReview(projectId, sheet("", []), null)).toEqual({ raised: 0, closed: 0 });
  });

  it("asks for a reason before a release with failures is approved, and again after a new failing review", async () => {
    as("pm");
    const { uploadCodeReview, setCodeReviewRelease } = await actions();
    const { updateRelease, saveCodeReviewReason } = await releaseActions();
    const approval = async () => (await prisma.release.findUniqueOrThrow({ where: { id: releaseId } })).approvalStatus;
    await uploadCodeReview(projectId, sheet("#4", ["errors"]), releaseId);
    await expect(updateRelease(releaseId, projectId, { approvalStatus: "Approved" })).rejects.toThrow(/1 Required code review check failed/);
    expect(await approval()).toBe("Pending");
    // Only approving asks: everything else about the release still saves.
    await updateRelease(releaseId, projectId, { deploymentStatus: "Deployed", approvalStatus: "Rejected" });
    await expect(saveCodeReviewReason(releaseId, "ok")).rejects.toThrow(/sentence/);
    await saveCodeReviewReason(releaseId, "The errors are logged by the gateway; fixed in 1.0.1.");
    await updateRelease(releaseId, projectId, { approvalStatus: "Approved" });
    expect(await approval()).toBe("Approved");

    await updateRelease(releaseId, projectId, { approvalStatus: "Pending" });
    await uploadCodeReview(projectId, sheet("#5", ["dry"]), releaseId);
    await expect(updateRelease(releaseId, projectId, { approvalStatus: "Approved" })).rejects.toThrow(/2 Required/);
    // Unlinked, #5 no longer holds this release up.
    await setCodeReviewRelease((await newest()).id, null);
    await updateRelease(releaseId, projectId, { approvalStatus: "Approved" });
    expect(await approval()).toBe("Approved");
  });

  it("doesn't link to another project's release", async () => {
    as("pm");
    const foreign = await prisma.release.create({ data: { projectId: otherProjectId, version: "9.9.9", name: "Theirs" } });
    const { uploadCodeReview, setCodeReviewRelease } = await actions();
    const before = await prisma.evidenceFile.count({ where: { projectId } });
    await expect(uploadCodeReview(projectId, sheet("#6", []), foreign.id)).rejects.toThrow(/no longer exists/);
    await expect(setCodeReviewRelease((await newest()).id, foreign.id)).rejects.toThrow(/no longer exists/);
    expect(await prisma.evidenceFile.count({ where: { projectId } })).toBe(before);
  });

  it("gives the Excel file and the blank one to people who can see code reviews, never to clients or guests", async () => {
    const { GET } = await import("@/app/api/projects/[projectId]/files/[fileId]/route");
    const { GET: template } = await import("@/app/api/projects/[projectId]/code-review-template/route");
    // Linked to a release, which the client can see.
    const { fileId } = await prisma.codeReview.findFirstOrThrow({ where: { projectId, releaseId } });
    const status = async () => [
      (await GET(new Request("http://localhost"), { params: Promise.resolve({ projectId, fileId: fileId! }) })).status,
      (await template(new Request("http://localhost"), { params: Promise.resolve({ projectId }) })).status,
    ];
    for (const [who, expected] of [["pm", 200], ["team", 200], ["client", 404], ["guest", 404], ["other", 404]] as const) {
      as(who);
      expect([who, ...(await status())]).toEqual([who, expected, expected]);
    }
    // Not even with every module opened up, as the "Full Visibility" preset does.
    const { codeReviewAccess } = await import("@/lib/code-reviews");
    await prisma.modulePermission.updateMany({ where: { module: "DELIVERY", membership: { projectId, userId: { in: [users.client, users.guest] } } }, data: { access: "WRITE" } });
    for (const who of ["client", "guest"] as const) {
      as(who);
      expect(await status()).toEqual([404, 404]);
      expect(await codeReviewAccess(projectId)).toBe("NONE");
      // Guests only read (step 2a), so a Write row doesn't let them write at all.
      await expect((await actions()).uploadCodeReview(projectId, sheet("#1", []), null)).rejects.toThrow(/permission/);
    }
  });

  it("keeps the reviews when their release is deleted", async () => {
    as("pm");
    const count = await prisma.codeReview.count({ where: { projectId } });
    await (await releaseActions()).deleteRelease(releaseId, projectId);
    expect(await prisma.codeReview.count({ where: { projectId } })).toBe(count);
    expect(await prisma.codeReview.count({ where: { projectId, releaseId: { not: null } } })).toBe(0);
  });
});
