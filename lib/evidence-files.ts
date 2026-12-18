import "server-only";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { appBaseUrl } from "@/lib/email";
import { validateUpload } from "@/lib/evidence-files-core";
import { storedFileKey } from "@/lib/file-storage-core";
import { putObject, readStoredFile, removeObjects } from "@/lib/file-storage";

// Where the files are kept (Supabase Storage or the database) is
// lib/file-storage.ts. People download through /api/projects/<id>/files/<fileId>,
// which checks their access first.

export function fileUrl(projectId: string, fileId: string): string {
  return `${appBaseUrl()}/api/projects/${projectId}/files/${fileId}`;
}

/**
 * Validates and stores one uploaded file against a project (and optionally a
 * checklist item or one recurring log). Returns the stored row's id and the
 * portal link to it, which is what goes in the item's evidence link.
 */
export async function saveEvidenceFile(input: {
  projectId: string;
  file: File;
  uploadedBy: string;
  checklistItemId?: string | null;
  occurrenceId?: string | null;
}): Promise<{ id: string; url: string; fileName: string }> {
  const { fileName, contentType } = validateUpload({ name: input.file.name, size: input.file.size });
  const bytes = Buffer.from(await input.file.arrayBuffer());
  const id = `ev${randomBytes(12).toString("hex")}`;
  const key = storedFileKey("evidence", input.projectId, id, fileName);
  const inStorage = await putObject(key, bytes, contentType);
  const storageKey = inStorage ? key : null;

  await prisma.evidenceFile.create({
    data: {
      id,
      projectId: input.projectId,
      checklistItemId: input.checklistItemId ?? null,
      occurrenceId: input.occurrenceId ?? null,
      fileName,
      contentType,
      size: bytes.length,
      storage: inStorage ? "supabase" : "db",
      storageKey,
      bytes: inStorage ? null : bytes,
      uploadedBy: input.uploadedBy,
    },
  });
  return { id, url: fileUrl(input.projectId, id), fileName };
}

/** The file's bytes, from wherever it's stored. */
export const readEvidenceFile = readStoredFile;

/** Removes the stored object (if any) and the row. */
export async function removeEvidenceFile(fileId: string): Promise<void> {
  const file = await prisma.evidenceFile.findUnique({ where: { id: fileId }, select: { storage: true, storageKey: true } });
  if (!file) return;
  if (file.storage === "supabase") await removeObjects([file.storageKey]);
  await prisma.evidenceFile.delete({ where: { id: fileId } });
}

/** A portal file link, if `link` is one for this project: lets callers tie a link back to its file. */
export function fileIdFromLink(link: string | null | undefined, projectId: string): string | null {
  if (!link) return null;
  const m = new RegExp(`/api/projects/${projectId}/files/(ev[0-9a-f]{24})$`).exec(link);
  return m ? m[1] : null;
}
