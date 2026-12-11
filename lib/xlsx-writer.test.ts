import { describe, it, expect } from "vitest";
import PizZip from "pizzip";
import * as XLSX from "xlsx";
import { buildStyledWorkbook, colName } from "./xlsx-writer";

describe("colName", () => {
  it("names columns like Excel", () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(colName)).toEqual(["A", "Z", "AA", "AB", "AZ", "BA", "ZZ", "AAA"]);
  });
});

describe("buildStyledWorkbook", () => {
  const buf = buildStyledWorkbook([
    {
      name: "First & Main",
      rows: [[{ v: "Title <x>", s: "title" }], ["plain", 3, { v: 0.5, s: "pct" }, null, { v: 1.234, s: "num" }]],
      merges: ["A1:C1"],
      colWidths: [20, 10],
      freeze: "B3",
    },
    { name: "Second", rows: [] },
  ]);

  it("reads back with the same values in a spreadsheet reader", () => {
    const wb = XLSX.read(buf, { type: "buffer" });
    expect(wb.SheetNames).toEqual(["First & Main", "Second"]);
    const ws = wb.Sheets["First & Main"];
    expect(ws.A1.v).toBe("Title <x>");
    expect(ws.A2.v).toBe("plain");
    expect(ws.B2.v).toBe(3);
    expect(ws.C2.v).toBe(0.5);
    expect(ws.D2).toBeUndefined();
    expect(ws.E2.v).toBe(1.234);
    expect(ws["!merges"]).toHaveLength(1);
  });

  it("writes styles, merges and frozen panes", () => {
    const zip = new PizZip(buf);
    expect(zip.file("xl/styles.xml")!.asText()).toContain("1F4E79");
    const sheet = zip.file("xl/worksheets/sheet1.xml")!.asText();
    expect(sheet).toContain('<mergeCell ref="A1:C1"/>');
    expect(sheet).toContain('topLeftCell="B3"');
  });
});
