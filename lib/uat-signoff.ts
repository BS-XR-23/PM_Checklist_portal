import "server-only";
import { prisma } from "@/lib/prisma";
import { appBaseUrl } from "@/lib/email";

// One client sign-off record (Cleanup M1): the Release's UAT sign-off is the
// record, and the PM checklist's "Obtain UAT sign-off from client" item (the
// one answering QMS Q38) follows it, so sign-off is typed once.

const NOTE_PREFIX = "Signed off on release ";

export function uatSignoffNote(version: string): string {
  return `${NOTE_PREFIX}${version} (from the Releases tab).`;
}

export function isUatSignoffNote(notes: string | null | undefined): boolean {
  return !!notes && notes.startsWith(NOTE_PREFIX) && notes.endsWith("(from the Releases tab).");
}

/**
 * Brings the UAT sign-off checklist item in line with the project's
 * releases. Any signed release completes it (date and release as evidence).
 * When no release is signed any more, it's reopened, but only if this sync
 * completed it; an item a person completed by hand is left alone.
 * Returns what changed, for the audit line.
 */
export async function syncUatSignoffItem(projectId: string): Promise<"completed" | "reopened" | null> {
  const item = await prisma.checklistItem.findFirst({
    where: { projectId, type: "PM", qmsRefs: { has: "Q38" } },
    select: { id: true, status: true, notes: true, link: true },
  });
  if (!item) return null;

  const signed = await prisma.release.findFirst({
    where: { projectId, uatSignoffStatus: "Signed" },
    orderBy: [{ uatSignoffDate: "desc" }, { updatedAt: "desc" }],
    select: { version: true, uatSignoffDate: true },
  });
  const releasesUrl = `${appBaseUrl()}/projects/${projectId}/delivery/releases`;

  if (signed && item.status !== "COMPLETED") {
    const today = new Date(new Date().setHours(0, 0, 0, 0));
    await prisma.checklistItem.update({
      where: { id: item.id },
      data: {
        status: "COMPLETED",
        actualDate: signed.uatSignoffDate ?? today,
        link: item.link ?? releasesUrl,
        // Keep any note a person wrote; otherwise record where this came from.
        notes: item.notes && !isUatSignoffNote(item.notes) ? item.notes : uatSignoffNote(signed.version),
      },
    });
    return "completed";
  }

  if (!signed && item.status === "COMPLETED" && isUatSignoffNote(item.notes)) {
    await prisma.checklistItem.update({
      where: { id: item.id },
      data: { status: "NOT_STARTED", actualDate: null, link: item.link === releasesUrl ? null : item.link, notes: null },
    });
    return "reopened";
  }
  return null;
}
