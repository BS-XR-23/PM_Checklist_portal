"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { normalizeTaskTitle } from "@/lib/format";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { aiAssistantAllowed } from "@/lib/ai-guard";

const rowsSchema = z
  .array(
    z.object({
      wbsNumber: z.string().trim().max(40),
      title: z.string().trim().min(1).max(300),
      storyPoints: z.number().finite().min(0).max(1000),
    })
  )
  .min(1)
  .max(1000);

/**
 * Saves the reviewed draft as WBS tasks on the Tasks tab. Rows with the same
 * WBS# and title as an existing task are skipped, like the spreadsheet
 * upload, so saving twice doesn't double the WBS.
 */
export async function saveDraftWbs(
  projectId: string,
  input: { wbsNumber: string; title: string; storyPoints: number }[],
  sourceName: string
): Promise<{ created: number; skipped: number }> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  if (!(await aiAssistantAllowed(user, projectId))) throw new Error("Only the project's PM can save an AI draft WBS.");
  const rows = rowsSchema.parse(input);

  const existing = await prisma.wbsTask.findMany({ where: { projectId }, select: { wbsNumber: true, title: true } });
  const key = (w: string, t: string) => `${w.trim().toLowerCase()}|${normalizeTaskTitle(t)}`;
  const seen = new Set(existing.map((t) => key(t.wbsNumber, t.title)));
  const fresh = rows.filter((r) => {
    const k = key(r.wbsNumber, r.title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (fresh.length > 0) {
    await prisma.wbsTask.createMany({
      data: fresh.map((r) => ({ projectId, wbsNumber: r.wbsNumber, title: r.title, storyPoints: Math.round(r.storyPoints * 100) / 100 })),
    });
  }
  const skipped = rows.length - fresh.length;
  const source = sourceName.trim().slice(0, 120) || "an SRS";
  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "WbsTask",
    summary: `Saved ${fresh.length} WBS task${fresh.length === 1 ? "" : "s"} from an AI draft of ${source}` + (skipped ? ` (skipped ${skipped} already in the WBS)` : ""),
  });

  revalidatePath(`/projects/${projectId}/delivery`);
  revalidatePath(`/projects/${projectId}/delivery/tasks`);
  revalidatePath(`/projects/${projectId}/dashboard`);
  return { created: fresh.length, skipped };
}
