// File storage rules (roadmap P1.5): where each kind of stored file lives in
// the bucket, and how a move run is summed up. Pure (no DB, no network);
// tested in file-storage-core.test.ts. The storage calls are in
// lib/file-storage.ts.

import { storageKeyFor } from "@/lib/evidence-files-core";

/** The three kinds of file the portal keeps: uploaded evidence and the two generated reports. */
export type StoredFileKind = "evidence" | "status-report" | "closing-report";
export const STORED_FILE_KINDS: StoredFileKind[] = ["evidence", "status-report", "closing-report"];

export const DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/**
 * The object path in the bucket. Everything sits under the project's id, so
 * one project's files can be found (and removed) together. Evidence keeps
 * its existing <projectId>/<fileId>/<name> paths; evidence ids start with
 * "ev", so they can't clash with the report folders.
 */
export function storedFileKey(kind: StoredFileKind, projectId: string, id: string, fileName?: string): string {
  if (kind === "evidence") return storageKeyFor(projectId, id, fileName ?? "file");
  return `${projectId}/${kind}s/${id}.docx`;
}

/** True when the bytes read back from storage are the ones sent. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// One run of the move job stops after this many files or this long, so it
// never holds up the worker's shutdown (which waits up to 10 minutes).
export const MOVE_BATCH_FILES = 100;
export const MOVE_BATCH_MS = 3 * 60_000;

export type MoveTally = { moved: number; failed: number; left: number };

/** The job's message. */
export function moveSummary(t: MoveTally): string {
  const parts = [t.moved === 0 && t.failed === 0 ? "No files to move" : `Moved ${t.moved} file(s) to Storage`];
  if (t.failed) parts.push(`${t.failed} failed and stay in the database for the next run`);
  parts.push(t.left === 0 ? "none left in the database" : `${t.left} still in the database`);
  return `${parts.join("; ")}.`;
}
