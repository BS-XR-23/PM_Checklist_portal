import { afterEach, beforeEach, describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { REGISTERS, gridFromFile, gridFromText, matchOption, parseDateCell, previewImport, templateWorkbook, type ImportContext } from "./register-import";

const ctx = (over: Partial<ImportContext> = {}): ImportContext => ({
  people: [{ id: "p1", name: "Rafi Ahmed" }],
  releases: [{ id: "r1", version: "1.0.0" }],
  uatCases: [{ id: "c1", code: "UAT-001" }],
  existingKeys: new Set(),
  ...over,
});

describe("gridFromText", () => {
  it("reads what Excel copies (tabs), with quoted line breaks", () => {
    expect(gridFromText('Description\tImpact\r\n"Two\nlines"\tHigh\r\n')).toEqual([["Description", "Impact"], ["Two\nlines", "High"]]);
  });
  it("falls back to commas, with Excel quoting", () => {
    expect(gridFromText('a,b\n"x, y","say ""hi"""')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
  });
});

describe("gridFromFile", () => {
  // East of UTC is where a date read as local midnight slips to the day before.
  const tz = process.env.TZ;
  beforeEach(() => { process.env.TZ = "Asia/Dhaka"; });
  afterEach(() => { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz; });

  /** Date cells as Excel stores them: a serial number with a date format. */
  const workbook = (date1904 = false) => {
    const ws = XLSX.utils.aoa_to_sheet([["Description", "Due", "Count"], ["A", 46387, 46387], ["B", 45292.75, 0.25]]);
    ws["B2"].z = "yyyy-mm-dd";
    ws["B3"].z = "d mmm yyyy h:mm";
    const wb = XLSX.utils.book_new();
    if (date1904) wb.Workbook = { WBProps: { date1904: true } };
    XLSX.utils.book_append_sheet(wb, ws, "S");
    return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  };

  it("keeps the calendar day of Excel date cells, and leaves plain numbers alone", () => {
    expect(gridFromFile(workbook())).toEqual([["Description", "Due", "Count"], ["A", "2026-12-31", "46387"], ["B", "2024-01-01", "0.25"]]);
  });
  it("reads an ArrayBuffer (a browser upload) the same way", () => {
    const b = workbook();
    const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    expect(gridFromFile(ab)[1]).toEqual(["A", "2026-12-31", "46387"]);
  });
  it("honours workbooks that count dates from 1904", () => {
    expect(gridFromFile(workbook(true))[1][1]).toBe("2031-01-01");
  });
  it("keeps CSV values as typed, so dates stay day-first", () => {
    // Starts with a byte-order mark, as Excel's "CSV UTF-8" does.
    const grid = gridFromFile(Buffer.from("\ufeffDescription,Due\nCaf\u00e9,12/05/2026\nB,5 Dec 2026\nC,2026-12-31\n"));
    expect(grid[1][0]).toBe("Caf\u00e9");
    expect(grid.slice(1).map((r) => parseDateCell(r[1]))).toEqual(["2026-05-12", "2026-12-05", "2026-12-31"]);
  });
});

describe("values", () => {
  it("parses the date formats people type", () => {
    expect(parseDateCell("2026-12-08")).toBe("2026-12-08");
    expect(parseDateCell("08/12/2026")).toBe("2026-12-08"); // day first
    expect(parseDateCell("8 Dec 2026")).toBe("2026-12-08");
    expect(parseDateCell("Dec 8, 2026")).toBe("2026-12-08");
    expect(parseDateCell("46364")).toBe("2026-12-08"); // Excel serial
    expect(parseDateCell("31/02/2026")).toBeNull();
    expect(parseDateCell("soon")).toBeNull();
  });
  it("matches list values loosely", () => {
    expect(matchOption("not started", ["NOT_STARTED", "PASSED"])).toBe("NOT_STARTED");
    expect(matchOption(" HIGH ", ["Low", "Medium", "High"])).toBe("High");
    expect(matchOption("In-Progress", ["In Progress"])).toBe("In Progress");
    expect(matchOption("maybe", ["Low"])).toBeNull();
  });
});

describe("previewImport", () => {
  it("maps columns by heading (aliases too), fills defaults and resolves people", () => {
    const p = previewImport("risks", [["Risk", "Likelihood", "Owner", "Ignored"], ["API late", "high", "rafi ahmed", "x"]], ctx());
    expect(p.columns.map((c) => c.key)).toEqual(["description", "probability", "ownerPersonId"]);
    expect(p.ignoredHeaders).toEqual(["Ignored"]);
    expect(p.rows[0]).toMatchObject({ line: 2, status: "new", values: { description: "API late", probability: "High", impact: "Medium", status: "Open", type: "Risk", ownerPersonId: "p1" } });
  });
  it("accepts the template's own headings", () => {
    const sheet = gridFromFile(templateWorkbook("dependencies"));
    const p = previewImport("dependencies", sheet, ctx());
    expect(p.rows[0].status).toBe("new");
    expect(p.rows[0].values.expectedDate).toBe("2026-12-20");
  });
  it("blocks rows with bad values, but only notes unknown people", () => {
    const p = previewImport("dependencies", [["Description", "Priority", "Expected date"], ["A", "Urgent", "tomorrow"], ["", "High", ""]], ctx());
    expect(p.rows[0].status).toBe("error");
    expect(p.rows[0].problems.join(" ")).toMatch(/Priority "Urgent".*Expected date "tomorrow"/);
    expect(p.rows[1].problems).toContain("Description is empty");
    const q = previewImport("risks", [["Description", "Owner"], ["B", "Nobody"]], ctx());
    expect(q.rows[0].status).toBe("new");
    expect(q.rows[0].problems[0]).toMatch(/left unassigned/);
  });
  it("skips duplicates of existing rows and of earlier rows", () => {
    const p = previewImport("risks", [["Description"], ["Old risk"], ["New  risk"], ["new risk"]], ctx({ existingKeys: new Set(["old risk"]) }));
    expect(p.rows.map((r) => r.status)).toEqual(["duplicate", "new", "duplicate"]);
    expect(p.counts).toEqual({ new: 1, duplicate: 2, error: 0 });
  });
  it("links defects to cases and releases, keyed by code", () => {
    const p = previewImport("uat-defects", [["Code", "Title", "Case", "Version", "Status"], ["DEF-1", "Bug", "uat-001", "1.0.0", "retest"]], ctx({ existingKeys: new Set(["code:def-2"]) }));
    expect(p.rows[0].values).toMatchObject({ uatCaseId: "c1", releaseId: "r1", status: "Retest", severity: "Medium" });
    expect(REGISTERS["uat-defects"].duplicateKey(p.rows[0].values)).toBe("code:def-1");
  });
  it("needs a heading row with the required columns", () => {
    expect(() => previewImport("releases", [["Name"], ["MVP"]], ctx())).toThrow(/"Version"/);
    expect(() => previewImport("releases", [], ctx())).toThrow(/Nothing to import/);
  });
});

describe("templateWorkbook", () => {
  it("has the headings, an example row and the allowed values", () => {
    const wb = XLSX.read(templateWorkbook("uat-cases"), { type: "buffer" });
    expect(wb.SheetNames).toEqual(["UAT cases", "Allowed values"]);
    const rows: string[][] = XLSX.utils.sheet_to_json(wb.Sheets["UAT cases"], { header: 1 });
    expect(rows[0]).toContain("Title *");
    expect(rows[1]).toContain("UAT-001");
  });
});
