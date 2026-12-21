// Paste from Excel and import templates (Phase 3): one engine for the
// project registers (risks, dependencies, UAT cases, UAT defects, releases).
// Pure (no DB) — tested in register-import.test.ts. Each register is a column
// spec; rows are matched to columns by header, values are checked against the
// same lists the pages use, and duplicates (of existing rows or earlier rows in
// the paste) are skipped, as in the WBS import.

import * as XLSX from "xlsx";
import { readWorkbook } from "@/lib/upload-rows";
import { unwrapCsvText } from "./upload-rows";
import {
  DEPENDENCY_PRIORITIES,
  DEPENDENCY_STATUSES,
  RELEASE_APPROVAL_STATUSES,
  RELEASE_DEPLOYMENT_STATUSES,
  RISK_LEVELS,
  RISK_STATUSES,
  RISK_TYPES,
  UAT_CASE_STATUSES,
  UAT_DEFECT_SEVERITIES,
  UAT_DEFECT_STATUSES,
} from "@/lib/constants";
import { UserError } from "@/lib/user-error";

export const RELEASE_TYPES = ["INTERNAL", "DEVELOPMENT", "QA", "STAGING", "UAT", "PRODUCTION", "HOTFIX"] as const;

type Kind = "text" | "date" | "enum" | "person" | "release" | "uatCase";

export type ColumnSpec = {
  key: string;
  label: string;
  aliases?: string[];
  kind: Kind;
  required?: boolean;
  options?: readonly string[];
  default?: string;
  example: string;
};

export type RegisterKey = "risks" | "dependencies" | "uat-cases" | "uat-defects" | "releases";

export type RegisterSpec = {
  key: RegisterKey;
  label: string; // plural, for messages
  module: "RISK_REGISTER" | "DEPENDENCIES" | "UAT" | "RELEASE";
  columns: ColumnSpec[];
  /** What makes two rows the same item. */
  duplicateKey: (v: Record<string, string | null>) => string;
};

// Headings and list values compare loosely: case, spaces, _ - / and the template's "*" don't matter.
const norm = (s: string) => s.replace(/\*/g, "").trim().toLowerCase().replace(/[\s_\-/]+/g, " ");
const dup = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export const REGISTERS: Record<RegisterKey, RegisterSpec> = {
  risks: {
    key: "risks",
    label: "risks",
    module: "RISK_REGISTER",
    duplicateKey: (v) => dup(v.description),
    columns: [
      { key: "type", label: "Type", kind: "enum", options: RISK_TYPES, default: "Risk", example: "Risk" },
      { key: "category", label: "Category", kind: "text", example: "Technical" },
      { key: "description", label: "Description", aliases: ["risk", "issue", "title"], kind: "text", required: true, example: "Third-party API may not be ready for UAT" },
      { key: "probability", label: "Probability", aliases: ["likelihood"], kind: "enum", options: RISK_LEVELS, default: "Medium", example: "High" },
      { key: "impact", label: "Impact", kind: "enum", options: RISK_LEVELS, default: "Medium", example: "High" },
      { key: "ownerPersonId", label: "Owner", kind: "person", example: "Rafi Ahmed" },
      { key: "mitigation", label: "Mitigation", aliases: ["response", "action"], kind: "text", example: "Agree a mock API with the vendor by sprint 3" },
      { key: "status", label: "Status", kind: "enum", options: RISK_STATUSES, default: "Open", example: "Open" },
      { key: "dateRaised", label: "Date raised", aliases: ["raised", "date"], kind: "date", example: "2026-12-08" },
      { key: "notes", label: "Notes", kind: "text", example: "" },
    ],
  },
  dependencies: {
    key: "dependencies",
    label: "dependencies",
    module: "DEPENDENCIES",
    duplicateKey: (v) => dup(v.description),
    columns: [
      { key: "category", label: "Category", kind: "text", example: "Content" },
      { key: "description", label: "Description", aliases: ["dependency", "item", "title"], kind: "text", required: true, example: "Brand guidelines and logo files" },
      { key: "preferredFormat", label: "Preferred format", aliases: ["format"], kind: "text", example: "PDF + SVG" },
      { key: "responsible", label: "Responsible", aliases: ["waiting on", "owner", "party"], kind: "text", example: "Client marketing" },
      { key: "priority", label: "Priority", kind: "enum", options: DEPENDENCY_PRIORITIES, default: "Medium", example: "High" },
      { key: "expectedDate", label: "Expected date", aliases: ["due date", "expected", "due"], kind: "date", example: "2026-12-20" },
      { key: "status", label: "Status", kind: "enum", options: DEPENDENCY_STATUSES, default: "Due", example: "Due" },
      { key: "notes", label: "Notes", kind: "text", example: "" },
    ],
  },
  "uat-cases": {
    key: "uat-cases",
    label: "UAT cases",
    module: "UAT",
    duplicateKey: (v) => (v.code ? `code:${dup(v.code)}` : `title:${dup(v.title)}`),
    columns: [
      { key: "code", label: "Code", aliases: ["id", "case id", "test id"], kind: "text", example: "UAT-001" },
      { key: "title", label: "Title", aliases: ["test case", "case"], kind: "text", required: true, example: "User can reset password by email" },
      { key: "scenario", label: "Scenario", kind: "text", example: "Forgotten password" },
      { key: "preconditions", label: "Preconditions", kind: "text", example: "Registered user" },
      { key: "steps", label: "Steps", kind: "text", example: "1. Open login 2. Click Forgot password 3. Follow the email link" },
      { key: "expectedResult", label: "Expected result", aliases: ["expected"], kind: "text", example: "User sets a new password and logs in" },
      { key: "priority", label: "Priority", kind: "enum", options: RISK_LEVELS, default: "Medium", example: "High" },
      { key: "status", label: "Status", kind: "enum", options: UAT_CASE_STATUSES, default: "NOT_STARTED", example: "Not started" },
      { key: "ownerPersonId", label: "Owner", aliases: ["tester"], kind: "person", example: "Mitu Das" },
      { key: "releaseId", label: "Release", aliases: ["version"], kind: "release", example: "1.0.0" },
      { key: "notes", label: "Notes", kind: "text", example: "" },
    ],
  },
  "uat-defects": {
    key: "uat-defects",
    label: "UAT defects",
    module: "UAT",
    duplicateKey: (v) => (v.code ? `code:${dup(v.code)}` : `title:${dup(v.title)}`),
    columns: [
      { key: "code", label: "Code", aliases: ["id", "defect id", "bug id"], kind: "text", example: "DEF-001" },
      { key: "title", label: "Title", aliases: ["defect", "bug", "summary"], kind: "text", required: true, example: "Reset email link expires too fast" },
      { key: "description", label: "Description", kind: "text", example: "Link expires after 1 minute instead of 24 hours" },
      { key: "severity", label: "Severity", kind: "enum", options: UAT_DEFECT_SEVERITIES, default: "Medium", example: "High" },
      { key: "priority", label: "Priority", kind: "enum", options: RISK_LEVELS, default: "Medium", example: "High" },
      { key: "status", label: "Status", kind: "enum", options: UAT_DEFECT_STATUSES, default: "Open", example: "Open" },
      { key: "ownerPersonId", label: "Owner", aliases: ["assignee"], kind: "person", example: "Rafi Ahmed" },
      { key: "reportedDate", label: "Reported date", aliases: ["reported"], kind: "date", example: "2026-12-08" },
      { key: "targetFixDate", label: "Target fix date", aliases: ["fix by", "target date"], kind: "date", example: "2026-12-12" },
      { key: "uatCaseId", label: "UAT case", aliases: ["case code", "case"], kind: "uatCase", example: "UAT-001" },
      { key: "releaseId", label: "Release", aliases: ["version"], kind: "release", example: "1.0.0" },
      { key: "notes", label: "Notes", kind: "text", example: "" },
    ],
  },
  releases: {
    key: "releases",
    label: "releases",
    module: "RELEASE",
    duplicateKey: (v) => dup(v.version),
    columns: [
      { key: "version", label: "Version", kind: "text", required: true, example: "1.0.0" },
      { key: "name", label: "Name", aliases: ["release"], kind: "text", example: "MVP release" },
      { key: "type", label: "Type", aliases: ["release type"], kind: "enum", options: RELEASE_TYPES, default: "INTERNAL", example: "UAT" },
      { key: "environment", label: "Environment", aliases: ["env"], kind: "text", example: "UAT server" },
      { key: "releaseDate", label: "Release date", aliases: ["date"], kind: "date", example: "2026-12-15" },
      { key: "ownerPersonId", label: "Owner", kind: "person", example: "Rafi Ahmed" },
      { key: "buildNumber", label: "Build number", aliases: ["build"], kind: "text", example: "142" },
      { key: "releaseNotes", label: "Release notes", aliases: ["notes"], kind: "text", example: "Login, signup, password reset" },
      { key: "deploymentStatus", label: "Deployment status", aliases: ["deployment", "status"], kind: "enum", options: RELEASE_DEPLOYMENT_STATUSES, default: "Planned", example: "Planned" },
      { key: "approvalStatus", label: "Approval status", aliases: ["approval"], kind: "enum", options: RELEASE_APPROVAL_STATUSES, default: "Pending", example: "Pending" },
      { key: "knownIssues", label: "Known issues", kind: "text", example: "" },
    ],
  },
};

export function isRegisterKey(v: string): v is RegisterKey {
  return v in REGISTERS;
}

// ---------------------------------------------------------------------------

/** Pasted text: tab-separated (what Excel and Sheets copy), else comma-separated. */
export function gridFromText(text: string): string[][] {
  const clean = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!clean.trim()) return [];
  if (clean.includes("\t")) return parseDelimited(clean, "\t");
  return parseDelimited(clean, ",");
}

/** Delimited text with Excel-style quoting ("a ""b""", line breaks inside quotes). */
function parseDelimited(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

/**
 * An uploaded .xlsx/.csv: the first sheet as text cells. Date cells become
 * yyyy-mm-dd here, from Excel's serial number, not via the library's Date
 * objects: those are local time, so the day could shift with the server's time
 * zone. `raw` keeps CSV values as typed, otherwise 12/05/2026 is read month-first.
 */
export function gridFromFile(buffer: ArrayBuffer | Buffer): string[][] {
  const wb = readWorkbook(buffer, { cellNF: true });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const date1904 = Boolean(wb.Workbook?.WBProps?.date1904);
  for (const [ref, cell] of Object.entries(sheet) as [string, XLSX.CellObject][]) {
    if (ref.startsWith("!") || cell.t !== "n" || typeof cell.v !== "number" || cell.v < 1) continue;
    if (!cell.z || !XLSX.SSF.is_date(cell.z)) continue;
    const d = XLSX.SSF.parse_date_code(cell.v, { date1904 }) as { y: number; m: number; d: number } | null;
    if (d) sheet[ref] = { t: "s", v: `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}` };
  }
  const raw: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
  return raw.map((r) => r.map((c) => String(unwrapCsvText(c) ?? "")));
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

/** yyyy-mm-dd, dd/mm/yyyy, d Mmm yyyy, Mmm d yyyy, or an Excel serial number. Returns yyyy-mm-dd or null. */
export function parseDateCell(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = (y: number, m: number, d: number) => {
    const dt = new Date(Date.UTC(y, m, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null;
    return dt.toISOString().slice(0, 10);
  };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return iso(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // day first, as in Bangladesh
  if (m) return iso(+m[3], +m[2] - 1, +m[1]);
  m = /^(\d{1,2})[\s-]([A-Za-z]{3,9})[\s,-]+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()] !== undefined) return iso(+m[3], MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1]);
  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()] !== undefined) return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Math.floor(Number(s));
    const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
    return dt.toISOString().slice(0, 10);
  }
  return null;
}

/** Matches a typed value to the list: "not started" → NOT_STARTED, "high" → High. */
export function matchOption(raw: string, options: readonly string[]): string | null {
  const key = norm(raw);
  return options.find((o) => norm(o) === key) ?? null;
}

export type ImportContext = {
  people: { id: string; name: string }[];
  releases: { id: string; version: string }[];
  uatCases: { id: string; code: string | null }[];
  /** duplicateKey() of the rows already in the register. */
  existingKeys: Set<string>;
};

export type ImportRow = {
  line: number; // row number in the paste/sheet (1 = header)
  values: Record<string, string | null>; // ready to save: ids for people/releases/cases, yyyy-mm-dd for dates
  display: Record<string, string>; // what the person typed, for the preview
  status: "new" | "duplicate" | "error";
  problems: string[];
};

export type ImportPreview = {
  register: RegisterKey;
  columns: { key: string; label: string }[]; // the recognised columns, in sheet order
  ignoredHeaders: string[];
  rows: ImportRow[];
  counts: { new: number; duplicate: number; error: number };
};

/** Reads a pasted or uploaded grid against a register's columns. Throws when no header row is recognised. */
export function previewImport(register: RegisterKey, grid: string[][], ctx: ImportContext): ImportPreview {
  const spec = REGISTERS[register];
  const nonEmpty = grid.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length === 0) throw new UserError("Nothing to import: paste rows with a heading row, or upload the template.");
  const header = nonEmpty[0].map((h) => norm(h));
  const colIndex = new Map<string, number>();
  const ignoredHeaders: string[] = [];
  header.forEach((h, i) => {
    if (!h) return;
    const col = spec.columns.find((c) => norm(c.label) === h || norm(c.key) === h || (c.aliases ?? []).some((a) => norm(a) === h));
    if (col && !colIndex.has(col.key)) colIndex.set(col.key, i);
    else ignoredHeaders.push(nonEmpty[0][i].trim());
  });
  const missingRequired = spec.columns.filter((c) => c.required && !colIndex.has(c.key));
  if (colIndex.size === 0 || missingRequired.length) {
    throw new UserError(
      `The first row must be the column headings, including ${spec.columns.filter((c) => c.required).map((c) => `"${c.label}"`).join(" and ")}. Download the template to see them all.`
    );
  }

  const personByName = new Map(ctx.people.map((p) => [dup(p.name), p.id]));
  const releaseByVersion = new Map(ctx.releases.map((r) => [dup(r.version), r.id]));
  const caseByCode = new Map(ctx.uatCases.filter((c) => c.code).map((c) => [dup(c.code), c.id]));
  const seen = new Set<string>();
  const rows: ImportRow[] = [];

  nonEmpty.slice(1).forEach((cells, i) => {
    const values: Record<string, string | null> = {};
    const display: Record<string, string> = {};
    const problems: string[] = [];
    for (const col of spec.columns) {
      const idx = colIndex.get(col.key);
      const raw = idx === undefined ? "" : (cells[idx] ?? "").trim();
      display[col.key] = raw;
      if (!raw) {
        if (col.required) problems.push(`${col.label} is empty`);
        values[col.key] = col.default ?? null;
        continue;
      }
      switch (col.kind) {
        case "text":
          values[col.key] = raw.slice(0, 5000);
          break;
        case "date": {
          const d = parseDateCell(raw);
          if (!d) problems.push(`${col.label} "${raw}" isn't a date`);
          values[col.key] = d;
          break;
        }
        case "enum": {
          const o = matchOption(raw, col.options ?? []);
          if (!o) problems.push(`${col.label} "${raw}" isn't one of ${(col.options ?? []).join(", ")}`);
          values[col.key] = o;
          break;
        }
        case "person": {
          const id = personByName.get(dup(raw));
          if (!id) problems.push(`no person named "${raw}" (left unassigned)`);
          values[col.key] = id ?? null;
          break;
        }
        case "release": {
          const id = releaseByVersion.get(dup(raw));
          if (!id) problems.push(`no release "${raw}" (left unlinked)`);
          values[col.key] = id ?? null;
          break;
        }
        case "uatCase": {
          const id = caseByCode.get(dup(raw));
          if (!id) problems.push(`no UAT case "${raw}" (left unlinked)`);
          values[col.key] = id ?? null;
          break;
        }
      }
    }
    // Unknown people/releases/cases are only a note; anything else blocks the row.
    const blocking = problems.filter((p) => !p.includes("(left "));
    const key = spec.duplicateKey(values);
    let status: ImportRow["status"] = "new";
    if (blocking.length) status = "error";
    else if (ctx.existingKeys.has(key)) {
      status = "duplicate";
      problems.push("already in the register");
    } else if (seen.has(key)) {
      status = "duplicate";
      problems.push("repeats an earlier row");
    }
    if (status !== "error") seen.add(key);
    rows.push({ line: i + 2, values, display, status, problems });
  });

  return {
    register,
    columns: spec.columns.filter((c) => colIndex.has(c.key)).sort((a, b) => (colIndex.get(a.key) as number) - (colIndex.get(b.key) as number)).map((c) => ({ key: c.key, label: c.label })),
    ignoredHeaders,
    rows,
    counts: {
      new: rows.filter((r) => r.status === "new").length,
      duplicate: rows.filter((r) => r.status === "duplicate").length,
      error: rows.filter((r) => r.status === "error").length,
    },
  };
}

/** The template: a heading row and one example row, as an .xlsx workbook. */
export function templateWorkbook(register: RegisterKey): Buffer {
  const spec = REGISTERS[register];
  const header = spec.columns.map((c) => c.label + (c.required ? " *" : ""));
  const example = spec.columns.map((c) => c.example);
  const choices = spec.columns.filter((c) => c.options).map((c) => [c.label, (c.options ?? []).join(", ")]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, example]), spec.label.slice(0, 31));
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([
      ["Column", "Allowed values"],
      ...choices,
      [],
      ["* = required. Dates: 2026-12-31 or 31/12/2026. People: their name as in the portal. Delete the example row before importing."],
    ]),
    "Allowed values"
  );
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
