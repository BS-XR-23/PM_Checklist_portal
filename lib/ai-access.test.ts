import { describe, expect, it } from "vitest";
import { aiAssistantEnabled, canUseAiAssistant } from "./ai-access";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

describe("AI assistant access", () => {
  it("is off unless the server turns it on", () => {
    expect(aiAssistantEnabled({})).toBe(false);
    expect(aiAssistantEnabled({ AI_ASSISTANT_ENABLED: "1" })).toBe(false);
    expect(aiAssistantEnabled({ AI_ASSISTANT_ENABLED: "true" })).toBe(true);
  });

  it("is for Super Admin and the project's PM, with Delivery write access", () => {
    expect(canUseAiAssistant(asRole("ADMIN"), true, "WRITE")).toBe(true);
    expect(canUseAiAssistant(asRole("PM"), true, "WRITE")).toBe(true);
    expect(canUseAiAssistant(asRole("PM"), false, "WRITE")).toBe(false);
    expect(canUseAiAssistant(asRole("PM"), true, "READ_FULL")).toBe(false);
    for (const role of ["TPM", "PROGRAM_MANAGER", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) {
      expect(canUseAiAssistant(asRole(role), true, "WRITE")).toBe(false);
    }
  });
});
