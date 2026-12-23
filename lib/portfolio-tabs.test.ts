import { describe, expect, it } from "vitest";
import { portfolioTabsFor } from "./portfolio-tabs";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

describe("portfolioTabsFor", () => {
  it("gives Super Admin, Admin and Management all three tabs", () => {
    for (const role of ["ADMIN", "TPM", "PROGRAM_MANAGER"] as const) expect(portfolioTabsFor(asRole(role)).map((t) => t.label)).toEqual(["Overview", "Timeline", "Summary"]);
  });
  it("gives nobody else the Portfolio", () => {
    for (const role of ["PM", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) expect(portfolioTabsFor(asRole(role))).toEqual([]);
  });
});
