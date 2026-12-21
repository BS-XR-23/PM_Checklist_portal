import { describe, expect, it } from "vitest";
import PizZip from "pizzip";
import * as XLSX from "xlsx";
import { buildCodeReviewTemplate } from "./code-review-template";

describe("the blank code review checklist", () => {
  const file = buildCodeReviewTemplate({ projectName: 'Tour & "Lobby"', date: "2026-12-21" });
  const book = XLSX.read(file);
  const sheet = book.Sheets["Code Review Checklist"];

  it("has BS23's layout: header in rows 2 to 4, headings in 6, fifteen checks to row 23", () => {
    expect(book.SheetNames).toEqual(["Code Review Checklist", "Guide Line"]);
    expect([sheet.A2.v, sheet.B2.v, sheet.C2.v]).toEqual(["Project Name", 'Tour & "Lobby"', "Git Branch"]);
    expect([sheet.B3.v, sheet.C3.v, sheet.C4.v]).toEqual(["2026-12-21", "Pull Request", "Review Type"]);
    expect(["A6", "B6", "C6", "D6", "E6"].map((c) => sheet[c].v)).toEqual(["Feature", "Checklist", "Preference", "Review Status", "Review Comment"]);
    expect([sheet.B7.v, sheet.B23.v].map((s: string) => s.slice(0, 12))).toEqual(["Have the req", "Use Sonarlin"]);
    expect(sheet["!merges"]!.map(XLSX.utils.encode_range).sort()).toEqual(["A13:A15", "A17:A20", "A21:A22", "A8:A12", "B13:B15", "C13:C15", "D13:D15", "D2:E2", "D3:E3", "D4:E4"].sort());
  });

  it("offers YES, NO and N/A, and colours them", () => {
    const xml = new PizZip(file).file("xl/worksheets/sheet1.xml")!.asText();
    expect(xml).toContain('sqref="D7:D23"><formula1>&quot;YES,NO,N/A&quot;</formula1>');
    expect(xml.match(/<cfRule /g)).toHaveLength(3);
    // The order Excel requires; it calls the file damaged otherwise.
    const order = ["<sheetViews>", "<sheetFormatPr", "<cols>", "<sheetData>", "<mergeCells", "<conditionalFormatting", "<dataValidations"].map((t) => xml.indexOf(t));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
  });

  it("keeps the Guide Line tab, including the length rule", () => {
    const text = XLSX.utils.sheet_to_csv(book.Sheets["Guide Line"]);
    expect(text).toContain("Method: 20~30; Class: 100~200");
    expect(text).toContain("Integration test feature coverage");
  });
});
