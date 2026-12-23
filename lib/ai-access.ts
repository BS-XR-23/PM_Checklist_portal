import type { AccessLevel } from "@prisma/client";
import { can, type AccessSubject } from "@/lib/access-core";

// Who gets the experimental AI assistant (plan section 8). It drafts work for
// the PM to review, so only the people who write the project's plan get it:
// Super Admin, and a PM on the projects where they're the PM (isProjectPm in
// lib/rbac.ts), with write access to the module the draft goes into. Everyone else never sees the
// page or downloads the model. Pure — tested in ai-access.test.ts.

/** Off unless the server sets AI_ASSISTANT_ENABLED=true, while it's an experiment. */
export function aiAssistantEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AI_ASSISTANT_ENABLED === "true";
}

export function canUseAiAssistant(who: AccessSubject, isProjectPm: boolean, moduleAccess: AccessLevel): boolean {
  return (can(who, "projects.writeAll") || (can(who, "projects.lead") && isProjectPm)) && moduleAccess === "WRITE";
}
