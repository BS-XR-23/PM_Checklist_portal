// Files kept in the database (evidence, status reports, closing reports) come
// back byte for byte through their download routes. Prisma 6 returns `Bytes`
// as a Uint8Array where Prisma 5 gave a Buffer. Same mocking as
// tests/project-reports.integration.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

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

describe("files stored in the database", () => {
  let project: { id: string };
  let pm: { id: string; name: string; email: string; role: "PM" };
  const request = () => new Request("http://localhost");
  const bytesOf = async (res: Response) => Buffer.from(await res.arrayBuffer());
  const actor = () => ({ id: pm.id, name: pm.name, email: pm.email, role: pm.role, ...asRole(pm.role) });

  beforeAll(async () => {
    project = await prisma.project.create({ data: { name: "[TEST] Stored files" } });
    const user = await prisma.user.create({ data: { email: `test-files-${Date.now()}@example.test`, name: "[TEST] files pm", passwordHash: "", role: "PM" } });
    pm = { id: user.id, name: user.name, email: user.email, role: "PM" };
    await prisma.projectMembership.create({ data: { userId: pm.id, projectId: project.id, role: "PM" } });
    currentSessionUserId = pm.id;
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { projectId: project.id } });
    await prisma.project.delete({ where: { id: project.id } });
    await prisma.user.delete({ where: { id: pm.id } });
    await prisma.$disconnect();
  });

  it("returns an evidence file exactly as uploaded", async () => {
    const { saveEvidenceFile } = await import("@/lib/evidence-files");
    const { GET } = await import("@/app/api/projects/[projectId]/files/[fileId]/route");
    // Every byte value, so any text conversion on the way would show.
    const sent = Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256));
    const { id } = await saveEvidenceFile({ projectId: project.id, file: new File([sent], "scan.pdf"), uploadedBy: pm.name });
    const res = await GET(request(), { params: Promise.resolve({ projectId: project.id, fileId: id }) });
    expect(res.status).toBe(200);
    expect((await bytesOf(res)).equals(sent)).toBe(true);
  });

  it("returns a status report as it was built", async () => {
    const { generateStatusReport } = await import("@/lib/status-report-service");
    const { GET } = await import("@/app/api/projects/[projectId]/reports/[reportId]/route");
    const report = await generateStatusReport({ projectId: project.id, start: new Date("2026-12-01"), end: new Date("2026-12-14"), commentary: null, actor: actor(), trigger: "manual" });
    const res = await GET(request(), { params: Promise.resolve({ projectId: project.id, reportId: report.id }) });
    expect(res.status).toBe(200);
    expect((await bytesOf(res)).equals(report.docx)).toBe(true);
  });

  it("returns a closing report as a Word file", async () => {
    const { generateClosingReport } = await import("@/lib/closing-report-service");
    const { GET } = await import("@/app/api/projects/[projectId]/closing-reports/[reportId]/route");
    const { default: PizZip } = await import("pizzip");
    const { id } = await generateClosingReport(project.id, actor());
    const res = await GET(request(), { params: Promise.resolve({ projectId: project.id, reportId: id }) });
    expect(res.status).toBe(200);
    expect(new PizZip(await bytesOf(res)).file("word/document.xml")?.asText()).toContain("[TEST] Stored files");
  });
});
