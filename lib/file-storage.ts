import "server-only";
import { prisma } from "@/lib/prisma";
import {
  DOCX_TYPE,
  MOVE_BATCH_FILES,
  MOVE_BATCH_MS,
  STORED_FILE_KINDS,
  moveSummary,
  sameBytes,
  storedFileKey,
  type StoredFileKind,
} from "@/lib/file-storage-core";
import { UserError } from "@/lib/user-error";

// Where the portal keeps files (roadmap P1.5): uploaded evidence, status
// reports and closing reports. With SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
// set they go to the private Supabase Storage bucket SUPABASE_STORAGE_BUCKET
// (default "evidence"; create it once in the Supabase dashboard, private), and
// the job "file-storage" moves any still kept in the database. Without them
// files stay in the database, so the portal works with no setup. People always
// download through the portal's own routes, which check access first. Plain
// REST: no Supabase SDK needed.

type StorageConfig = { url: string; key: string; bucket: string };

function storageConfig(): StorageConfig | null {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { url, key, bucket: process.env.SUPABASE_STORAGE_BUCKET || "evidence" };
}

export function fileStorageMode(): "supabase" | "db" {
  return storageConfig() ? "supabase" : "db";
}

export function fileStorageBucket(): string | null {
  return storageConfig()?.bucket ?? null;
}

function headers(cfg: StorageConfig, extra: Record<string, string> = {}) {
  return { Authorization: `Bearer ${cfg.key}`, apikey: cfg.key, ...extra };
}

/** Stores one object. Returns false when storage isn't set up. Throws when the upload fails. */
export async function putObject(key: string, bytes: Uint8Array, contentType: string, opts: { overwrite?: boolean } = {}): Promise<boolean> {
  const cfg = storageConfig();
  if (!cfg) return false;
  const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${key}`, {
    method: "POST",
    headers: headers(cfg, { "Content-Type": contentType, "x-upsert": opts.overwrite ? "true" : "false" }),
    body: new Uint8Array(bytes), // a plain ArrayBuffer-backed copy, as fetch wants
  });
  if (!res.ok) throw new UserError(`The file couldn't be stored (${res.status}). Try again, or ask a Super Admin to check the storage settings.`);
  return true;
}

async function getObject(key: string): Promise<Buffer> {
  const cfg = storageConfig();
  if (!cfg) throw new UserError("File storage isn't configured on this server.");
  const res = await fetch(`${cfg.url}/storage/v1/object/authenticated/${cfg.bucket}/${key}`, { headers: headers(cfg) });
  if (!res.ok) throw new UserError(`The file couldn't be read from storage (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

/** Removes objects, best effort: a stray object costs storage, a failed delete shouldn't block the person. */
export async function removeObjects(keys: (string | null | undefined)[]): Promise<void> {
  const cfg = storageConfig();
  const list = keys.filter((k): k is string => !!k);
  if (!cfg || list.length === 0) return;
  for (let i = 0; i < list.length; i += 500) {
    await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}`, {
      method: "DELETE",
      headers: headers(cfg, { "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes: list.slice(i, i + 500) }),
    }).catch(() => undefined);
  }
}

/** A stored file's bytes, from wherever it's kept. */
export async function readStoredFile(file: { storage: string; storageKey: string | null; bytes: Uint8Array | Buffer | null }): Promise<Buffer> {
  if (file.storage === "db") {
    if (!file.bytes) throw new UserError("File content is missing.");
    return Buffer.from(file.bytes);
  }
  if (!file.storageKey) throw new UserError("File content is missing.");
  return getObject(file.storageKey);
}

// --- Moving files out of the database ---------------------------------------

type DbFile = { id: string; projectId: string; bytes: Uint8Array; contentType: string; fileName?: string };

const inDb = { storage: "db" } as const;

/** Each kind's table, seen the same way: find a file still in the database, and mark it moved. */
const TABLES: Record<
  StoredFileKind,
  {
    next: (take: number, skip: string[]) => Promise<{ id: string }[]>;
    load: (id: string) => Promise<DbFile | null>;
    markMoved: (id: string, key: string, size: number) => Promise<number>;
    countInDb: () => Promise<number>;
    countInStorage: () => Promise<number>;
    exists: (id: string) => Promise<boolean>;
  }
> = {
  evidence: {
    next: (take, skip) => prisma.evidenceFile.findMany({ where: { ...inDb, bytes: { not: null }, id: { notIn: skip } }, select: { id: true }, orderBy: { createdAt: "asc" }, take }),
    load: async (id) => {
      const f = await prisma.evidenceFile.findFirst({ where: { id, ...inDb }, select: { id: true, projectId: true, bytes: true, contentType: true, fileName: true } });
      return f?.bytes ? { ...f, bytes: f.bytes } : null;
    },
    markMoved: async (id, key) =>
      (await prisma.evidenceFile.updateMany({ where: { id, ...inDb }, data: { storage: "supabase", storageKey: key, bytes: null } })).count,
    countInDb: () => prisma.evidenceFile.count({ where: { ...inDb, bytes: { not: null } } }),
    countInStorage: () => prisma.evidenceFile.count({ where: { storage: "supabase" } }),
    exists: async (id) => (await prisma.evidenceFile.count({ where: { id } })) > 0,
  },
  "status-report": {
    next: (take, skip) => prisma.statusReport.findMany({ where: { ...inDb, docx: { not: null }, id: { notIn: skip } }, select: { id: true }, orderBy: { createdAt: "asc" }, take }),
    load: async (id) => {
      const r = await prisma.statusReport.findFirst({ where: { id, ...inDb }, select: { id: true, projectId: true, docx: true } });
      return r?.docx ? { id: r.id, projectId: r.projectId, bytes: r.docx, contentType: DOCX_TYPE } : null;
    },
    markMoved: async (id, key, size) =>
      (await prisma.statusReport.updateMany({ where: { id, ...inDb }, data: { storage: "supabase", storageKey: key, size, docx: null } })).count,
    countInDb: () => prisma.statusReport.count({ where: { ...inDb, docx: { not: null } } }),
    countInStorage: () => prisma.statusReport.count({ where: { storage: "supabase" } }),
    exists: async (id) => (await prisma.statusReport.count({ where: { id } })) > 0,
  },
  "closing-report": {
    next: (take, skip) => prisma.closingReport.findMany({ where: { ...inDb, docx: { not: null }, id: { notIn: skip } }, select: { id: true }, orderBy: { createdAt: "asc" }, take }),
    load: async (id) => {
      const r = await prisma.closingReport.findFirst({ where: { id, ...inDb }, select: { id: true, projectId: true, docx: true } });
      return r?.docx ? { id: r.id, projectId: r.projectId, bytes: r.docx, contentType: DOCX_TYPE } : null;
    },
    markMoved: async (id, key, size) =>
      (await prisma.closingReport.updateMany({ where: { id, ...inDb }, data: { storage: "supabase", storageKey: key, size, docx: null } })).count,
    countInDb: () => prisma.closingReport.count({ where: { ...inDb, docx: { not: null } } }),
    countInStorage: () => prisma.closingReport.count({ where: { storage: "supabase" } }),
    exists: async (id) => (await prisma.closingReport.count({ where: { id } })) > 0,
  },
};

/**
 * Moves one file from the database to Storage: upload, read it back and
 * compare, and only then clear the database copy. Any failure leaves the
 * database copy in place. Returns false when there was nothing to move
 * (storage not set up, or the file is already moved or gone).
 */
export async function moveFileToStorage(kind: StoredFileKind, id: string): Promise<boolean> {
  if (!storageConfig()) return false;
  const table = TABLES[kind];
  const file = await table.load(id);
  if (!file) return false;
  const key = storedFileKey(kind, file.projectId, file.id, file.fileName);
  // Overwrite: a run that stopped after uploading leaves the same object behind.
  await putObject(key, file.bytes, file.contentType, { overwrite: true });
  const back = await getObject(key);
  if (!sameBytes(back, file.bytes)) throw new Error(`${key}: the copy in Storage doesn't match the database.`);
  const marked = await table.markMoved(file.id, key, file.bytes.length);
  // Deleted meanwhile: don't leave an object nobody points at. (Moved by
  // another run instead: that run points at this same key, so keep it.)
  if (marked === 0 && !(await table.exists(file.id))) await removeObjects([key]);
  return marked > 0;
}

/** Right after a report is generated: move it if storage is set up. Never fails the caller; the job retries. */
export async function moveNewFileToStorage(kind: StoredFileKind, id: string): Promise<void> {
  try {
    await moveFileToStorage(kind, id);
  } catch (err) {
    console.error(`[file-storage] ${kind} ${id} stays in the database for now:`, err);
  }
}

export async function storedFileCounts(): Promise<{ inDb: number; inStorage: number }> {
  let inDbTotal = 0;
  let inStorage = 0;
  for (const kind of STORED_FILE_KINDS) {
    const [a, b] = await Promise.all([TABLES[kind].countInDb(), TABLES[kind].countInStorage()]);
    inDbTotal += a;
    inStorage += b;
  }
  return { inDb: inDbTotal, inStorage };
}

/** The job: moves files still in the database to Storage, a batch at a time, oldest first. */
export async function runFileStorageMove(now: () => number = Date.now): Promise<string> {
  if (!storageConfig()) return "Storage isn't set up (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY), so files stay in the database.";
  const started = now();
  let moved = 0;
  let failed = 0;
  let firstError: unknown = null;
  for (const kind of STORED_FILE_KINDS) {
    const failedIds: string[] = [];
    while (moved + failed < MOVE_BATCH_FILES && now() - started < MOVE_BATCH_MS) {
      const batch = await TABLES[kind].next(Math.min(20, MOVE_BATCH_FILES - moved - failed), failedIds);
      if (batch.length === 0) break;
      for (const { id } of batch) {
        try {
          if (await moveFileToStorage(kind, id)) moved++;
        } catch (err) {
          failed++;
          failedIds.push(id);
          firstError ??= err;
          console.error(`[file-storage] couldn't move ${kind} ${id}:`, err);
        }
        if (now() - started >= MOVE_BATCH_MS) break;
      }
    }
  }
  const { inDb } = await storedFileCounts();
  const message = moveSummary({ moved, failed, left: inDb });
  // Fail the run so it's retried and shows red on Jobs & Email; the files that moved stay moved.
  if (failed > 0) throw new Error(`${message} First error: ${firstError instanceof Error ? firstError.message : String(firstError)}`);
  return message;
}
