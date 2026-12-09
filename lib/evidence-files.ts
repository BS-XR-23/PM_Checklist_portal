import "server-only";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { appBaseUrl } from "@/lib/email";
import { storageKeyFor, validateUpload } from "@/lib/evidence-files-core";

// Where evidence files live. With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// set, files go to the private Supabase Storage bucket SUPABASE_STORAGE_BUCKET
// (default "evidence", create it once in the Supabase dashboard, private);
// without them they're kept in the database, so uploads work with no setup.
// Either way people download through /api/projects/<id>/files/<fileId>,
// which checks their access first. Plain REST: no Supabase SDK needed.

type SupabaseConfig = { url: string; key: string; bucket: string };

function supabaseConfig(): SupabaseConfig | null {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_STORAGE_BUCKET || "evidence" };
}

export function evidenceStorageMode(): "supabase" | "db" {
  return supabaseConfig() ? "supabase" : "db";
}

function headers(cfg: SupabaseConfig, extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key, ...extra };
}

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
  const cfg = supabaseConfig();

  let storageKey: string | null = null;
  if (cfg) {
    storageKey = storageKeyFor(input.projectId, id, fileName);
    const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${storageKey}`, {
      method: "POST",
      headers: headers(cfg, { "Content-Type": contentType, "x-upsert": "false" }),
      body: bytes,
    });
    if (!res.ok) throw new Error(`The file couldn't be stored (${res.status}). Try again, or ask an Admin to check the storage settings.`);
  }

  await prisma.evidenceFile.create({
    data: {
      id,
      projectId: input.projectId,
      checklistItemId: input.checklistItemId ?? null,
      occurrenceId: input.occurrenceId ?? null,
      fileName,
      contentType,
      size: bytes.length,
      storage: cfg ? "supabase" : "db",
      storageKey,
      bytes: cfg ? null : bytes,
      uploadedBy: input.uploadedBy,
    },
  });
  return { id, url: fileUrl(input.projectId, id), fileName };
}

/** The file's bytes, from wherever it's stored. */
export async function readEvidenceFile(file: { storage: string; storageKey: string | null; bytes: Uint8Array | Buffer | null }): Promise<Buffer> {
  if (file.storage === "db") {
    if (!file.bytes) throw new Error("File content is missing.");
    return Buffer.from(file.bytes);
  }
  const cfg = supabaseConfig();
  if (!cfg || !file.storageKey) throw new Error("File storage isn't configured on this server.");
  const res = await fetch(`${cfg.url}/storage/v1/object/authenticated/${cfg.bucket}/${file.storageKey}`, { headers: headers(cfg) });
  if (!res.ok) throw new Error(`The file couldn't be read from storage (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

/** Removes the stored object (if any) and the row. */
export async function removeEvidenceFile(fileId: string): Promise<void> {
  const file = await prisma.evidenceFile.findUnique({ where: { id: fileId }, select: { storage: true, storageKey: true } });
  if (!file) return;
  const cfg = supabaseConfig();
  if (file.storage === "supabase" && cfg && file.storageKey) {
    // Best effort: a stray object costs storage, a failed delete shouldn't block the person.
    await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}`, {
      method: "DELETE",
      headers: headers(cfg, { "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes: [file.storageKey] }),
    }).catch(() => undefined);
  }
  await prisma.evidenceFile.delete({ where: { id: fileId } });
}

/** A portal file link, if `link` is one for this project: lets callers tie a link back to its file. */
export function fileIdFromLink(link: string | null | undefined, projectId: string): string | null {
  if (!link) return null;
  const m = new RegExp(`/api/projects/${projectId}/files/(ev[0-9a-f]{24})$`).exec(link);
  return m ? m[1] : null;
}
