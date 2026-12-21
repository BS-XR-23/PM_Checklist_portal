// Evidence file rules: what may be uploaded and how it's named. Pure (no DB,
// no network) — tested in evidence-files-core.test.ts; storage itself is
// lib/evidence-files.ts.

import { UserError } from "@/lib/user-error";

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

// Documents, images, mail and archives people use as QMS evidence. No HTML,
// SVG or scripts: the portal serves these files from its own domain.
const ALLOWED: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  eml: "message/rfc822",
  msg: "application/vnd.ms-outlook",
  zip: "application/zip",
  mp4: "video/mp4",
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED);
export const ACCEPT_ATTRIBUTE = ALLOWED_EXTENSIONS.map((e) => `.${e}`).join(",");

/** Shown inline in the browser; everything else downloads. */
const INLINE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp", "text/plain", "video/mp4"]);

export function extensionOf(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return m ? m[1].toLowerCase() : "";
}

/** Keeps the name readable but safe for a header and a storage path. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "file";
  const cleaned = base.replace(/[^\w.\- ()]+/g, "_").replace(/\s+/g, " ").trim().slice(-120);
  return cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : "file";
}

/** Checks an upload; returns the content type the portal will serve it with. Throws a message for the person. */
export function validateUpload(file: { name: string; size: number }): { fileName: string; contentType: string } {
  if (file.size <= 0) throw new UserError("That file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new UserError(`Files can be up to ${MAX_FILE_BYTES / 1024 / 1024} MB.`);
  const fileName = safeFileName(file.name);
  const contentType = ALLOWED[extensionOf(fileName)];
  if (!contentType) throw new UserError(`That file type isn't accepted. Use one of: ${ALLOWED_EXTENSIONS.join(", ")}.`);
  return { fileName, contentType };
}

export function isInlineType(contentType: string): boolean {
  return INLINE_TYPES.has(contentType);
}

/** The object path in the storage bucket: per project, unique per file. */
export function storageKeyFor(projectId: string, fileId: string, fileName: string): string {
  return `${projectId}/${fileId}/${encodeURIComponent(safeFileName(fileName))}`;
}

/** Content-Disposition with an ASCII fallback and the UTF-8 name. */
export function contentDisposition(fileName: string, inline: boolean): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
