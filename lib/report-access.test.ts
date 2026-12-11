import { describe, it, expect } from "vitest";
import { canGenerateReports, canViewReports } from "./report-access";

describe("report access", () => {
  it("shows reports to the deal team and management, not clients or guests", () => {
    for (const r of ["ADMIN", "TPM", "PROGRAM_MANAGER"] as const) expect(canViewReports(r, false)).toBe(true);
    expect(canViewReports("PM", true)).toBe(true);
    for (const r of ["CLIENT", "LIMITED", "TEAM_MEMBER"] as const) expect(canViewReports(r, false)).toBe(false);
  });
  it("hides them from a global PM who is only a Team member on the project", () => {
    expect(canViewReports("PM", false)).toBe(false);
    expect(canGenerateReports("PM", false, "WRITE")).toBe(false);
  });
  it("lets the project's PM and Super Admin with write access generate", () => {
    expect(canGenerateReports("PM", true, "WRITE")).toBe(true);
    expect(canGenerateReports("ADMIN", false, "WRITE")).toBe(true);
    expect(canGenerateReports("PM", true, "READ_FULL")).toBe(false);
    expect(canGenerateReports("TPM", false, "WRITE")).toBe(false);
  });
});
