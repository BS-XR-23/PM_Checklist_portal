import { describe, it, expect } from "vitest";
import { MAX_FILE_BYTES, contentDisposition, extensionOf, formatBytes, isInlineType, safeFileName, storageKeyFor, validateUpload } from "./evidence-files-core";

describe("validateUpload", () => {
  it("accepts evidence documents and returns the served type", () => {
    expect(validateUpload({ name: "Sign-off.PDF", size: 1000 })).toEqual({ fileName: "Sign-off.PDF", contentType: "application/pdf" });
    expect(validateUpload({ name: "minutes.docx", size: 10 }).contentType).toContain("wordprocessingml");
  });
  it("refuses empty, too big, unknown or risky types", () => {
    expect(() => validateUpload({ name: "a.pdf", size: 0 })).toThrow(/empty/);
    expect(() => validateUpload({ name: "a.pdf", size: MAX_FILE_BYTES + 1 })).toThrow(/10 MB/);
    for (const n of ["page.html", "x.svg", "run.exe", "noext"]) expect(() => validateUpload({ name: n, size: 5 })).toThrow(/isn't accepted/);
  });
});

describe("names", () => {
  it("strips paths and odd characters", () => {
    expect(safeFileName("C:\\Users\\me\\UAT sign-off <v2>.pdf")).toBe("UAT sign-off _v2_.pdf");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("..")).toBe("file");
  });
  it("reads the extension", () => {
    expect(extensionOf("a.tar.GZ")).toBe("gz");
    expect(extensionOf("README")).toBe("");
  });
  it("builds a per-project storage key", () => {
    expect(storageKeyFor("p1", "f1", "UAT sign-off.pdf")).toBe("p1/f1/UAT%20sign-off.pdf");
  });
  it("writes a header-safe Content-Disposition", () => {
    expect(contentDisposition('Ré"port.pdf', false)).toBe(`attachment; filename="R__port.pdf"; filename*=UTF-8''R%C3%A9%22port.pdf`);
    expect(contentDisposition("a.pdf", true).startsWith("inline;")).toBe(true);
  });
});

describe("misc", () => {
  it("shows PDFs and images inline, downloads the rest", () => {
    expect(isInlineType("application/pdf")).toBe(true);
    expect(isInlineType("application/zip")).toBe(false);
  });
  it("formats sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3.5 * 1024 * 1024)).toBe("3.5 MB");
  });
});
