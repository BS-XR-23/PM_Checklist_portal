import { describe, it, expect } from "vitest";
import { canGenerateReports, canViewReports } from "./report-access";

describe("report access", () => {
  it("shows reports to the deal team and management, not clients or guests", () => {
    for (const r of ["ADMIN", "TPM", "PROGRAM_MANAGER", "PM"] as const) expect(canViewReports(r)).toBe(true);
    for (const r of ["CLIENT", "LIMITED"] as const) expect(canViewReports(r)).toBe(false);
  });
  it("lets the PM and Super Admin with write access generate", () => {
    expect(canGenerateReports("PM", "WRITE")).toBe(true);
    expect(canGenerateReports("ADMIN", "WRITE")).toBe(true);
    expect(canGenerateReports("PM", "READ_FULL")).toBe(false);
    expect(canGenerateReports("TPM", "WRITE")).toBe(false);
  });
});
