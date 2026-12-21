import { describe, expect, it } from "vitest";
import { portfolioTabsFor } from "./portfolio-tabs";

describe("portfolioTabsFor", () => {
  it("gives Super Admin, Admin and Management all three tabs", () => {
    for (const role of ["ADMIN", "TPM", "PROGRAM_MANAGER"] as const) expect(portfolioTabsFor(role).map((t) => t.label)).toEqual(["Overview", "Timeline", "Presales"]);
  });
  it("gives nobody else the Portfolio, though a PM sees presales", () => {
    for (const role of ["PM", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) expect(portfolioTabsFor(role)).toEqual([]);
  });
});
