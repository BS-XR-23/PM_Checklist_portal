import * as XLSX from "xlsx";

/**
 * An uploaded .xlsx/.csv: the first sheet as one object per row, keyed by
 * heading. `raw` keeps CSV values as typed; without it the library turns them
 * into numbers, so phone 01712345678 loses its 0 and WBS# 1.10 becomes 1.1.
 * CSV values are therefore always text: read number columns with uploadNumber.
 */
export function rowsFromUpload(buffer: ArrayBuffer | Buffer): Record<string, unknown>[] {
  const workbook = XLSX.read(buffer, { type: buffer instanceof ArrayBuffer ? "array" : "buffer", raw: true });
  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { defval: "" });
  return rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, unwrapCsvText(value)])));
}

/** ="0171" → 0171: how a CSV made for Excel protects leading zeros. */
export function unwrapCsvText<T>(value: T): T | string {
  const m = typeof value === "string" ? /^="(.*)"$/.exec(value) : null;
  return m ? m[1] : value;
}

/** A number cell, or the text of one ("1,000" → 1000). Blank or not a number → 0. */
export function uploadNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(String(value ?? "").replace(/,/g, "").trim());
  return Number.isNaN(n) ? 0 : n;
}
