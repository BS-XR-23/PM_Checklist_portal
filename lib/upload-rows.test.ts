import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { rowsFromUpload, uploadNumber } from "./upload-rows";

describe("rowsFromUpload", () => {
  it("keeps CSV digits as typed", () => {
    const rows = rowsFromUpload(Buffer.from("WBS#,Title,Phone\n1.10,A,01712345678\n1.1,B,+8801712345678\n1-2,C,\n"));
    expect(rows).toEqual([
      { "WBS#": "1.10", Title: "A", Phone: "01712345678" },
      { "WBS#": "1.1", Title: "B", Phone: "+8801712345678" },
      { "WBS#": "1-2", Title: "C", Phone: "" },
    ]);
  });
  it('unwraps ="0171", the Excel way to protect zeros in a CSV', () => {
    expect(rowsFromUpload(Buffer.from('Name,Phone\nA,="0171"\n'))).toEqual([{ Name: "A", Phone: "0171" }]);
  });
  it("reads an ArrayBuffer (a browser upload) the same way", () => {
    const ab = new TextEncoder().encode("Name,Phone\nA,01712345678\n").buffer as ArrayBuffer;
    expect(rowsFromUpload(ab)).toEqual([{ Name: "A", Phone: "01712345678" }]);
  });
  it("reads Bangla, accents and dashes in a CSV, with or without a byte order mark", () => {
    const want = [{ Name: "José Ñandú", Title: "লগইন পাতা – v2" }];
    for (const bom of ["", "\uFEFF"]) expect(rowsFromUpload(Buffer.from(`${bom}Name,Title\nJosé Ñandú,লগইন পাতা – v2\n`, "utf8"))).toEqual(want);
    // An older Excel's Western European CSV still opens.
    expect(rowsFromUpload(Buffer.from("Name\nJosé\n", "latin1"))).toEqual([{ Name: "José" }]);
  });
  it("leaves .xlsx cells as they are: text stays text, numbers stay numbers", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ "WBS#": "1.10", "Story Points": 2.5, Phone: "01712345678" }]), "S");
    const file = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
    expect(rowsFromUpload(file)).toEqual([{ "WBS#": "1.10", "Story Points": 2.5, Phone: "01712345678" }]);
  });
});

describe("uploadNumber", () => {
  it("reads numbers and their text", () => {
    expect([2.5, "2.5", " 3 ", "1,000", "", null, "n/a"].map(uploadNumber)).toEqual([2.5, 2.5, 3, 1000, 0, 0, 0]);
  });
});
