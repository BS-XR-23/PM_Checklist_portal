// The Portfolio Summary against a database: what loadSummary reads for a
// period, and who may download it. The test's rows sit in January 2001 (a
// custom range), so other tests' data in the shared database can't change the
// figures. Same mocking as tests/code-reviews.integration.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { NextRequest } from "next/server";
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

const d = (s: string) => new Date(`${s}T00:00:00Z`);
const JANUARY_2001 = { period: "custom", from: "2001-01-01", to: "2001-01-31" };

describe("portfolio summary", () => {
  const stamp = Date.now();
  const users: Record<"tpm" | "mgmt" | "pm" | "client", string> = { tpm: "", mgmt: "", pm: "", client: "" };
  let projectId = "";
  let archivedId = "";

  beforeAll(async () => {
    for (const [key, role] of [["tpm", "TPM"], ["mgmt", "PROGRAM_MANAGER"], ["pm", "PM"], ["client", "CLIENT"]] as const) {
      users[key] = (await prisma.user.create({ data: { email: `test-ps-${key}-${stamp}@example.test`, name: `[TEST] ps ${key}`, passwordHash: "", role } })).id;
    }
    const project = await prisma.project.create({ data: { name: `[TEST] Summary ${stamp}`, contractValue: 10_000, startDate: d("2001-01-10"), endDate: d("2001-01-31") } });
    projectId = project.id;
    archivedId = (await prisma.project.create({ data: { name: `[TEST] Summary archived ${stamp}`, status: "ARCHIVED", startDate: d("2000-12-15") } })).id;

    await prisma.milestone.create({ data: { projectId, name: "Design", status: "COMPLETED", plannedDate: d("2001-01-15"), actualDate: d("2001-01-18"), payment: { create: { paymentPct: 0.3, invoiceStatus: "Invoiced" } } } });
    await prisma.milestone.create({ data: { projectId, name: "Build", plannedDate: d("2001-01-25"), forecastDate: d("2001-02-10"), payment: { create: { paymentPct: 0.5 } } } });
    await prisma.milestone.create({ data: { projectId, name: "Kick-off", status: "COMPLETED", plannedDate: d("2000-12-20"), actualDate: d("2000-12-20") } });
    await prisma.release.create({ data: { projectId, version: "1.0", name: "First", type: "PRODUCTION", releaseDate: d("2001-01-20"), deploymentStatus: "Deployed" } });
    await prisma.release.create({ data: { projectId, version: "0.9", name: "Trial", releaseDate: d("2001-01-21"), deploymentStatus: "Failed" } });
    await prisma.riskItem.create({ data: { projectId, description: "Key person leaves", probability: "High", impact: "High", dateRaised: d("2001-01-05"), escalatedAt: d("2001-01-06") } });
    await prisma.riskItem.create({ data: { projectId: archivedId, description: "Old risk", probability: "High", impact: "Medium", dateRaised: d("2000-12-05") } });
    const review = { projectId, branch: "", participants: "", reviewType: "Final", uploadedBy: users.tpm };
    await prisma.codeReview.create({ data: { ...review, pullRequest: "#1", prKey: `test-${stamp}#1`, createdAt: d("2001-01-12"), checks: [{ key: "unit-tests", feature: "Testing", question: "Unit tests pass?", short: "Unit tests", required: true, answer: "NO", value: "NO", comment: "" }] } });
    await prisma.codeReview.create({ data: { ...review, pullRequest: "#2", prKey: `test-${stamp}#2`, createdAt: d("2001-01-13"), checks: [] } });
    const snapshot = { projectId, reasons: [], stage: "Execution", openHighRisks: 0, overdueMilestones: 0, overdueDependencies: 0, overdueChecklistItems: 0 };
    await prisma.healthSnapshot.create({ data: { ...snapshot, weekOf: d("2000-12-24"), rag: "GREEN", governancePct: 0.4 } });
    await prisma.healthSnapshot.create({ data: { ...snapshot, weekOf: d("2001-01-07"), rag: "AMBER", governancePct: 0.5 } });
    await prisma.healthSnapshot.create({ data: { ...snapshot, weekOf: d("2001-01-28"), rag: "RED", reasons: ["Milestone overdue"], governancePct: 0.6 } });
  });

  afterAll(async () => {
    await prisma.project.deleteMany({ where: { id: { in: [projectId, archivedId] } } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  });

  it("reads the period's milestones, releases, risks, reviews and snapshots, against the period before", async () => {
    const { loadSummary } = await import("@/lib/portfolio-summary");
    const { period, report } = await loadSummary(JANUARY_2001, false);
    expect(period).toMatchObject({ key: "custom", range: { from: "2001-01-01", to: "2001-02-01" }, prev: { from: "2000-12-01", to: "2001-01-01" }, current: false });

    expect(report.headline).toMatchObject({ started: { now: 1, before: 1 }, plannedToEnd: 1, health: { GREEN: 0, AMBER: 0, RED: 1, NONE: 0 }, healthBefore: { GREEN: 1, AMBER: 0, RED: 0, NONE: 0 } });
    expect(report.attention).toEqual([{ projectId, name: `[TEST] Summary ${stamp}`, from: "GREEN", to: "RED", reasons: ["Milestone overdue"] }]);
    expect(report.delivery).toMatchObject({ due: { now: 2, before: 1 }, met: { now: 0, before: 1 }, late: { now: 1, before: 0 }, missed: { now: 1, before: 0 }, reforecast: 1, releases: { now: 1, before: 0 }, productionReleases: { now: 1, before: 0 } });
    expect(report.money).toMatchObject({ planned: { now: 8_000, before: 0 }, earned: { now: 3_000, before: 0 }, earnedInvoiced: 3_000 });
    expect(report.risk).toMatchObject({ newHighRisks: { now: 1, before: 1 }, escalations: { now: 1, before: 0 }, reviewedPrs: { now: 2, before: 0 }, failedReviews: { now: 1, before: 0 } });
    expect(report.risk.governance.now).toBeCloseTo(0.6);
    expect(report.risk.governance.before).toBeCloseTo(0.4);
    expect(report.presales).toBeNull();
  });

  it("adds presales only when asked", async () => {
    const { loadSummary } = await import("@/lib/portfolio-summary");
    const { report } = await loadSummary(JANUARY_2001, true);
    expect(report.presales).toMatchObject({ newLeads: { now: 0, before: 0 }, won: { now: 0, before: 0 } });
    expect(typeof report.presales?.openCount).toBe("number");
  });

  it("downloads as Excel for the Portfolio's roles only, for the period asked", async () => {
    const { GET } = await import("@/app/api/portfolio/summary/export/route");
    const req = () => new NextRequest("http://localhost/api/portfolio/summary/export?period=custom&from=2001-01-01&to=2001-01-31");
    for (const who of ["pm", "client"] as const) {
      currentSessionUserId = users[who];
      expect((await GET(req())).status).toBe(404);
    }
    currentSessionUserId = null;
    expect((await GET(req())).status).toBe(404);

    currentSessionUserId = users.tpm;
    const res = await GET(req());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Disposition")).toContain("Portfolio_Summary_2001-01-01_to_2001-01-31.xlsx");
    const book = XLSX.read(new Uint8Array(await res.arrayBuffer()));
    expect(book.SheetNames).toEqual(["Summary", "Coming up", "Got worse"]);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets.Summary);
    expect(rows.find((r) => r.Figure === "Done late")).toMatchObject({ "1 Jan – 31 Jan 2001": 1, "the 31 days before": 0 });
    expect(rows.some((r) => r.Section === "Presales")).toBe(true); // Admin sees presales
    const worse = XLSX.utils.sheet_to_json<Record<string, unknown>>(book.Sheets["Got worse"]);
    expect(worse).toEqual([{ Project: `[TEST] Summary ${stamp}`, Was: "Healthy", Now: "Critical", Reasons: "Milestone overdue" }]);

    currentSessionUserId = users.mgmt;
    expect((await GET(req())).status).toBe(200);
  });
});
