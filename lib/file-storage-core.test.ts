import { describe, expect, it } from "vitest";
import { moveSummary, sameBytes, storedFileKey } from "@/lib/file-storage-core";

describe("storedFileKey", () => {
  it("keeps evidence at its existing path", () => {
    expect(storedFileKey("evidence", "p1", "ev123", "Sign off.pdf")).toBe("p1/ev123/Sign%20off.pdf");
  });
  it("puts reports in a folder per kind under the project", () => {
    expect(storedFileKey("status-report", "p1", "r1")).toBe("p1/status-reports/r1.docx");
    expect(storedFileKey("closing-report", "p1", "r2")).toBe("p1/closing-reports/r2.docx");
  });
});

describe("sameBytes", () => {
  it("compares length and content", () => {
    expect(sameBytes(Buffer.from("abc"), new Uint8Array([97, 98, 99]))).toBe(true);
    expect(sameBytes(Buffer.from("abc"), Buffer.from("abd"))).toBe(false);
    expect(sameBytes(Buffer.from("abc"), Buffer.from("ab"))).toBe(false);
  });
});

describe("moveSummary", () => {
  it("says when there was nothing to do", () => {
    expect(moveSummary({ moved: 0, failed: 0, left: 0 })).toBe("No files to move; none left in the database.");
  });
  it("counts moves, failures and what's left", () => {
    expect(moveSummary({ moved: 3, failed: 1, left: 5 })).toBe(
      "Moved 3 file(s) to Storage; 1 failed and stay in the database for the next run; 5 still in the database."
    );
  });
});
