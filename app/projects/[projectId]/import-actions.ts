"use server";

// Paste from Excel / import templates (Phase 3). Preview reads the paste or
// file and shows what will be added; apply reads it again (never trusting the
// browser's copy), adds only the rows that are new and valid, and writes one
// audit line for the import.

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { parseDateInput } from "@/lib/format";
import { REGISTERS, gridFromFile, gridFromText, isRegisterKey, previewImport, type ImportContext, type ImportPreview, type RegisterKey } from "@/lib/register-import";
import type { ReleaseType } from "@prisma/client";
import { UserError } from "@/lib/user-error";

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 1000;

async function readGrid(formData: FormData): Promise<string[][]> {
  const file = formData.get("file");
  if (file && typeof file === "object" && "arrayBuffer" in file && (file as File).size > 0) {
    if ((file as File).size > MAX_BYTES) throw new UserError("That file is over 5 MB.");
    return gridFromFile(await (file as File).arrayBuffer());
  }
  const text = formData.get("text");
  return gridFromText(typeof text === "string" ? text : "");
}

async function contextFor(projectId: string, register: RegisterKey): Promise<ImportContext> {
  const spec = REGISTERS[register];
  const [people, releases, uatCases] = await Promise.all([
    prisma.person.findMany({ select: { id: true, name: true } }),
    prisma.release.findMany({ where: { projectId }, select: { id: true, version: true } }),
    prisma.uatCase.findMany({ where: { projectId }, select: { id: true, code: true } }),
  ]);
  let existing: Record<string, string | null>[] = [];
  if (register === "risks") existing = await prisma.riskItem.findMany({ where: { projectId }, select: { description: true } });
  else if (register === "dependencies") existing = await prisma.dependencyItem.findMany({ where: { projectId }, select: { description: true } });
  else if (register === "uat-cases") existing = await prisma.uatCase.findMany({ where: { projectId }, select: { code: true, title: true } });
  else if (register === "uat-defects") existing = await prisma.uatDefect.findMany({ where: { projectId }, select: { code: true, title: true } });
  else existing = releases.map((r) => ({ version: r.version }));
  return { people, releases, uatCases, existingKeys: new Set(existing.map(spec.duplicateKey)) };
}

async function prepare(projectId: string, register: string, formData: FormData) {
  if (!isRegisterKey(register)) throw new UserError("Unknown register.");
  const user = await requireModuleWrite(projectId, REGISTERS[register].module);
  const grid = await readGrid(formData);
  if (grid.length > MAX_ROWS + 1) throw new UserError(`Import up to ${MAX_ROWS} rows at a time.`);
  const preview = previewImport(register, grid, await contextFor(projectId, register));
  return { user, preview };
}

export async function previewRegisterImport(projectId: string, register: string, formData: FormData): Promise<ImportPreview> {
  return (await prepare(projectId, register, formData)).preview;
}

const PATHS: Record<RegisterKey, string> = {
  risks: "risks",
  dependencies: "dependencies",
  "uat-cases": "delivery/uat",
  "uat-defects": "delivery/uat",
  releases: "delivery/releases",
};

export async function applyRegisterImport(projectId: string, register: string, formData: FormData): Promise<{ added: number; skipped: number }> {
  const { user, preview } = await prepare(projectId, register, formData);
  const rows = preview.rows.filter((r) => r.status === "new").map((r) => r.values);
  const date = (v: string | null) => parseDateInput(v);
  const today = new Date(new Date().setHours(0, 0, 0, 0));
  const reg = preview.register;

  if (rows.length) {
    if (reg === "risks") {
      const base = (await prisma.riskItem.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0;
      await prisma.riskItem.createMany({
        data: rows.map((v, i) => ({
          projectId,
          order: base + i + 1,
          type: v.type ?? "Risk",
          category: v.category,
          description: v.description as string,
          probability: v.probability ?? "Medium",
          impact: v.impact ?? "Medium",
          ownerPersonId: v.ownerPersonId,
          mitigation: v.mitigation,
          status: v.status ?? "Open",
          dateRaised: date(v.dateRaised) ?? today,
          notes: v.notes,
        })),
      });
    } else if (reg === "dependencies") {
      const base = (await prisma.dependencyItem.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0;
      await prisma.dependencyItem.createMany({
        data: rows.map((v, i) => ({
          projectId,
          order: base + i + 1,
          category: v.category,
          description: v.description as string,
          preferredFormat: v.preferredFormat,
          responsible: v.responsible,
          priority: v.priority ?? "Medium",
          expectedDate: date(v.expectedDate),
          status: v.status ?? "Due",
          notes: v.notes,
        })),
      });
    } else if (reg === "uat-cases") {
      const base = (await prisma.uatCase.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0;
      await prisma.uatCase.createMany({
        data: rows.map((v, i) => ({
          projectId,
          order: base + i + 1,
          code: v.code,
          title: v.title as string,
          scenario: v.scenario,
          preconditions: v.preconditions,
          steps: v.steps,
          expectedResult: v.expectedResult,
          priority: v.priority ?? "Medium",
          status: v.status ?? "NOT_STARTED",
          ownerPersonId: v.ownerPersonId,
          releaseId: v.releaseId,
          notes: v.notes,
        })),
      });
    } else if (reg === "uat-defects") {
      const base = (await prisma.uatDefect.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0;
      await prisma.uatDefect.createMany({
        data: rows.map((v, i) => ({
          projectId,
          order: base + i + 1,
          code: v.code,
          title: v.title as string,
          description: v.description,
          severity: v.severity ?? "Medium",
          priority: v.priority ?? "Medium",
          status: v.status ?? "Open",
          ownerPersonId: v.ownerPersonId,
          reportedDate: date(v.reportedDate) ?? today,
          targetFixDate: date(v.targetFixDate),
          uatCaseId: v.uatCaseId,
          releaseId: v.releaseId,
          notes: v.notes,
        })),
      });
    } else {
      await prisma.release.createMany({
        data: rows.map((v) => ({
          projectId,
          version: v.version as string,
          name: v.name ?? (v.version as string),
          type: (v.type ?? "INTERNAL") as ReleaseType,
          environment: v.environment,
          releaseDate: date(v.releaseDate),
          ownerPersonId: v.ownerPersonId,
          buildNumber: v.buildNumber,
          releaseNotes: v.releaseNotes,
          deploymentStatus: v.deploymentStatus ?? "Planned",
          approvalStatus: v.approvalStatus ?? "Pending",
          knownIssues: v.knownIssues,
        })),
        skipDuplicates: true,
      });
    }
  }

  const skipped = preview.counts.duplicate + preview.counts.error;
  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "Import",
    summary: `Imported ${rows.length} ${REGISTERS[reg].label}${skipped ? ` (skipped ${skipped}: duplicates or rows with errors)` : ""}`,
  });
  revalidatePath(`/projects/${projectId}/${PATHS[reg]}`);
  revalidatePath(`/projects/${projectId}/dashboard`);
  return { added: rows.length, skipped };
}
