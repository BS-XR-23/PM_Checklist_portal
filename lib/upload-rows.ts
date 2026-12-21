import * as XLSX from "xlsx";

/**
 * Opens an uploaded .xlsx, .xls or .csv with CSV values kept as typed. A CSV
 * without a byte order mark, such as Jira's, is read as UTF-8: the library
 * would take it for a Western European file and garble Bangla, accents and
 * dashes. One that isn't valid UTF-8 (saved by an older Excel) is left to it.
 */
export function readWorkbook(buffer: ArrayBuffer | Buffer, options: { cellNF?: boolean } = {}): XLSX.WorkBook {
  const bytes = new Uint8Array(buffer);
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const oldExcel = bytes[0] === 0xd0 && bytes[1] === 0xcf;
  if (!zip && !oldExcel) {
    try {
      return XLSX.read(new TextDecoder("utf-8", { fatal: true }).decode(bytes), { ...options, type: "string", raw: true });
    } catch {
      // Not UTF-8: read below.
    }
  }
  return XLSX.read(buffer, { ...options, type: buffer instanceof ArrayBuffer ? "array" : "buffer", raw: true });
}

/**
 * An uploaded .xlsx/.csv: the first sheet as one object per row, keyed by
 * heading. `raw` keeps CSV values as typed; without it the library turns them
 * into numbers, so phone 01712345678 loses its 0 and WBS# 1.10 becomes 1.1.
 * CSV values are therefore always text: read number columns with uploadNumber.
 */
export function rowsFromUpload(buffer: ArrayBuffer | Buffer): Record<string, unknown>[] {
  const workbook = readWorkbook(buffer);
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
