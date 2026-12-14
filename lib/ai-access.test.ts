import { describe, expect, it } from "vitest";
import { aiAssistantEnabled, canUseAiAssistant } from "./ai-access";

describe("AI assistant access", () => {
  it("is off unless the server turns it on", () => {
    expect(aiAssistantEnabled({})).toBe(false);
    expect(aiAssistantEnabled({ AI_ASSISTANT_ENABLED: "1" })).toBe(false);
    expect(aiAssistantEnabled({ AI_ASSISTANT_ENABLED: "true" })).toBe(true);
  });

  it("is for Super Admin and the project's PM, with Delivery write access", () => {
    expect(canUseAiAssistant("ADMIN", true, "WRITE")).toBe(true);
    expect(canUseAiAssistant("PM", true, "WRITE")).toBe(true);
    expect(canUseAiAssistant("PM", false, "WRITE")).toBe(false);
    expect(canUseAiAssistant("PM", true, "READ_FULL")).toBe(false);
    for (const role of ["TPM", "PROGRAM_MANAGER", "TEAM_MEMBER", "CLIENT", "LIMITED"] as const) {
      expect(canUseAiAssistant(role, true, "WRITE")).toBe(false);
    }
  });
});
