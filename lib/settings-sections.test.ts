import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import nextConfig from "../next.config.mjs";
import { SETTINGS_SECTIONS, settingsSectionsFor } from "./settings-sections";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

describe("the Settings page", () => {
  it("has a page behind every section", () => {
    for (const s of SETTINGS_SECTIONS) expect(existsSync(`app${s.href}/page.tsx`), s.href).toBe(true);
  });
  it("shows every section to a Super Admin, and only preferences to everyone else", () => {
    expect(settingsSectionsFor(asRole("ADMIN"))).toEqual(SETTINGS_SECTIONS);
    for (const role of ["TPM", "PROGRAM_MANAGER", "PM", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) {
      expect(settingsSectionsFor(asRole(role)).map((s) => s.href)).toEqual(["/settings"]);
    }
  });
  it("still opens from the old Admin addresses", async () => {
    const moved = (await nextConfig.redirects!()).filter((r) => r.source.startsWith("/admin/"));
    expect(moved.map((r) => r.destination).sort()).toEqual(SETTINGS_SECTIONS.filter((s) => s.superAdminOnly).map((s) => s.href).sort());
    for (const r of moved) expect(existsSync(`app${r.source}/page.tsx`), r.source).toBe(false);
  });
});
