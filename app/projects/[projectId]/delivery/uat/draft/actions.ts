"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { normalizeTaskTitle } from "@/lib/format";
import { requireModuleWrite, writeAudit } from "@/lib/rbac";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { UAT_PRIORITIES } from "@/lib/uat-cases-ai";
import { UserError } from "@/lib/user-error";

const inputSchema = z.object({
  releaseId: z.string().trim().max(40).nullable(),
  cases: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        scenario: z.string().trim().max(400),
        preconditions: z.string().trim().max(500),
        steps: z.string().trim().max(4000),
        expectedResult: z.string().trim().max(1000),
        priority: z.enum(UAT_PRIORITIES),
        milestoneId: z.string().trim().max(40).nullable(),
      })
    )
    .min(1)
    .max(500),
});

export type DraftUatInput = z.infer<typeof inputSchema>;

/**
 * Saves the reviewed AI draft as UAT cases (status Not started). A title
 * already on the project is skipped, so saving twice doesn't double the
 * register. The release and milestones must belong to this project.
 */
export async function saveDraftUatCases(projectId: string, input: DraftUatInput): Promise<{ created: number; skipped: number }> {
  const user = await requireModuleWrite(projectId, "UAT");
  if (!(await aiAssistantAllowed(user, projectId, "UAT"))) throw new UserError("Only the project's PM can save AI-drafted test cases.");
  const { releaseId, cases } = inputSchema.parse(input);

  const [release, milestones, existing] = await Promise.all([
    releaseId ? prisma.release.findFirst({ where: { id: releaseId, projectId }, select: { id: true } }) : null,
    prisma.milestone.findMany({ where: { projectId }, select: { id: true } }),
    prisma.uatCase.findMany({ where: { projectId }, select: { title: true } }),
  ]);
  if (releaseId && !release) throw new UserError("That release isn't on this project.");
  const milestoneIds = new Set(milestones.map((m) => m.id));

  const seen = new Set(existing.map((c) => normalizeTaskTitle(c.title)));
  const fresh = cases.filter((c) => {
    const k = normalizeTaskTitle(c.title);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  if (fresh.length > 0) {
    // The register lists cases by createdAt; one timestamp per row keeps
    // the draft's order (a single INSERT would give them all the same one).
    const base = Date.now();
    await prisma.uatCase.createMany({
      data: fresh.map((c, i) => ({
        projectId,
        releaseId: releaseId || null,
        milestoneId: c.milestoneId && milestoneIds.has(c.milestoneId) ? c.milestoneId : null,
        title: c.title,
        scenario: c.scenario || null,
        preconditions: c.preconditions || null,
        steps: c.steps || null,
        expectedResult: c.expectedResult || null,
        priority: c.priority,
        createdAt: new Date(base + i),
      })),
    });
  }

  const skipped = cases.length - fresh.length;
  await writeAudit({
    actor: user,
    projectId,
    action: "create",
    entityType: "UatCase",
    summary:
      `Saved ${fresh.length} UAT case${fresh.length === 1 ? "" : "s"} from an AI draft` + (skipped ? ` (skipped ${skipped} already in the register)` : ""),
  });

  revalidatePath(`/projects/${projectId}/delivery/uat`);
  revalidatePath(`/projects/${projectId}/delivery`);
  revalidatePath(`/projects/${projectId}/activity`);
  return { created: fresh.length, skipped };
}
