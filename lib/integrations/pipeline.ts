import "server-only";
import { Prisma, type ProjectIntegration } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/rbac";
import { getSystemActor } from "@/lib/system-actor";
import { applyChecklistRules } from "@/lib/checklist-rules";
import { saveEvidenceFile } from "@/lib/evidence-files";
import type { AutoSnapshot } from "@/lib/checklist-rules-core";
import { hashToken } from "@/lib/integrations/secrets";
import { recordSync } from "@/lib/integrations/store";
import { releaseChanges, type ReleaseEvent } from "@/lib/integrations/pipeline-core";

// Releases from the pipeline (Phase 4). A deploy step posts to
// /api/integrations/pipeline/releases with the project's token; the release is
// created or updated as the System actor, and the production-deploy rule
// (Phase 2) completes its checklist item when a production release is
// Deployed. A security scan report posted to .../evidence attaches to the
// release and completes the DevOps scan item (QMS Q36).

export const SCAN_RULE = "pipeline-scan";
const VIA = " (from the pipeline)";

/** The pipeline integration a bearer token belongs to, if it's switched on. */
export async function integrationForToken(authorization: string | null): Promise<ProjectIntegration | null> {
  const m = /^Bearer\s+(\S+)$/i.exec(authorization?.trim() ?? "");
  if (!m) return null;
  const row = await prisma.projectIntegration.findUnique({ where: { tokenHash: hashToken(m[1]) } });
  if (!row || row.kind !== "PIPELINE" || !row.enabled) return null;
  const project = await prisma.project.findUnique({ where: { id: row.projectId }, select: { deletedAt: true } });
  return project && !project.deletedAt ? row : null;
}

function revalidateRelease(projectId: string) {
  try {
    revalidatePath(`/projects/${projectId}/delivery/releases`);
    revalidatePath(`/projects/${projectId}`, "layout");
  } catch {
    // Outside a request.
  }
}

export async function recordReleaseEvent(integration: ProjectIntegration, event: ReleaseEvent): Promise<{ releaseId: string; created: boolean; status: string }> {
  let result: { releaseId: string; created: boolean; status: string } | null = null;
  const outcome = await recordSync(integration, "release", "pipeline", async () => {
    const actor = await getSystemActor();
    const projectId = integration.projectId;
    const existing = await prisma.release.findUnique({ where: { projectId_version: { projectId, version: event.version } } });
    const changes = releaseChanges(event, existing, new Date());

    if (!existing) {
      let created;
      try {
        created = await prisma.release.create({ data: { projectId, version: event.version, ...(changes as Omit<Prisma.ReleaseUncheckedCreateInput, "projectId" | "version">) } });
      } catch (err) {
        // Two pipeline calls for the same new version at once: the other one made it.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
        return { status: "FAILED", message: `Release ${event.version} was being created by another call; send it again.` };
      }
      await writeAudit({ actor, projectId, action: "create", entityType: "Release", entityId: created.id, summary: `Added release "${created.version} — ${created.name}"${VIA}: ${created.deploymentStatus}` });
      result = { releaseId: created.id, created: true, status: created.deploymentStatus };
    } else if (Object.keys(changes).length) {
      const updated = await prisma.release.update({ where: { id: existing.id }, data: changes });
      await writeAudit({
        actor,
        projectId,
        action: "update",
        entityType: "Release",
        entityId: existing.id,
        summary: `Updated release "${existing.version} — ${existing.name}"${VIA}${changes.deploymentStatus ? `: ${changes.deploymentStatus}` : ""}`,
        diff: { before: existing, changes } as unknown as Prisma.InputJsonValue,
      });
      result = { releaseId: existing.id, created: false, status: updated.deploymentStatus };
    } else {
      result = { releaseId: existing.id, created: false, status: existing.deploymentStatus };
    }

    // A production release marked Deployed completes the deploy checklist item (Phase 2 rule).
    const completed = await applyChecklistRules(projectId);
    revalidateRelease(projectId);
    const r = result!;
    return {
      status: "SUCCESS",
      message: `${r.created ? "Added" : Object.keys(changes).length ? "Updated" : "No change to"} release ${event.version}: ${r.status}.${completed ? ` Completed ${completed} checklist item(s).` : ""}`,
      changes: (r.created ? 1 : Object.keys(changes).length ? 1 : 0) + completed,
    };
  });
  if (!result) throw new Error(outcome.message);
  return result;
}

/** A report from the pipeline (a security scan, by default) filed on the release and the DevOps scan item. */
export async function recordReleaseEvidence(integration: ProjectIntegration, version: string, file: File, kind: string): Promise<{ fileId: string; url: string }> {
  let saved: { fileId: string; url: string } | null = null;
  const outcome = await recordSync(integration, "evidence", "pipeline", async () => {
    const projectId = integration.projectId;
    const release = await prisma.release.findUnique({ where: { projectId_version: { projectId, version } } });
    if (!release) return { status: "FAILED", message: `No release ${version} yet: send the release first, then its report.` };
    const actor = await getSystemActor();
    const isScan = kind === "security-scan";
    const scanItem = isScan
      ? await prisma.checklistItem.findFirst({ where: { projectId, type: "DEVOPS", isRecurring: false, qmsRefs: { has: "Q36" } }, orderBy: { order: "asc" } })
      : null;

    const stored = await saveEvidenceFile({ projectId, file, uploadedBy: `${actor.name}${VIA}`, checklistItemId: scanItem?.id ?? null });
    await prisma.evidenceFile.update({ where: { id: stored.id }, data: { releaseId: release.id } });
    saved = { fileId: stored.id, url: stored.url };
    await writeAudit({ actor, projectId, action: "create", entityType: "EvidenceFile", entityId: stored.id, summary: `Attached ${stored.fileName} to release ${version}${VIA}` });

    let completed = false;
    if (scanItem && !scanItem.autoOptOut && scanItem.status !== "COMPLETED" && scanItem.status !== "NOT_APPLICABLE") {
      const snapshot: AutoSnapshot = { status: scanItem.status, actualDate: scanItem.actualDate?.toISOString() ?? null, link: scanItem.link, notes: scanItem.notes };
      const updated = await prisma.checklistItem.updateMany({
        where: { id: scanItem.id, status: scanItem.status, autoOptOut: false },
        data: {
          status: "COMPLETED",
          actualDate: new Date(new Date().setHours(0, 0, 0, 0)),
          link: stored.url,
          notes: scanItem.notes?.trim() ? scanItem.notes : `Security scan report for release ${version}, uploaded by the pipeline.`,
          autoRule: SCAN_RULE,
          autoSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      if (updated.count) {
        completed = true;
        await writeAudit({ actor, projectId, action: "update", entityType: "ChecklistItem", entityId: scanItem.id, summary: `Completed "${scanItem.itemText.slice(0, 60)}" with the pipeline's scan report`, diff: { before: snapshot, rule: SCAN_RULE } });
      }
    }
    revalidateRelease(projectId);
    return { status: "SUCCESS", message: `Attached ${stored.fileName} to release ${version}.${completed ? " Completed the security scan checklist item." : ""}`, changes: completed ? 2 : 1 };
  });
  if (!saved) throw new Error(outcome.message);
  return saved;
}
