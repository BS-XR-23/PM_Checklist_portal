import "server-only";
import type { ModuleName } from "@prisma/client";
import { getModuleAccess, isProjectPm, type CurrentUser } from "@/lib/rbac";
import { aiAssistantEnabled, canUseAiAssistant } from "@/lib/ai-access";

// Server-side check for the AI assistant's pages and actions (the rule itself
// is in lib/ai-access.ts). `module` is the one the draft is saved into:
// Delivery for the WBS, UAT for test cases.
export async function aiAssistantAllowed(user: CurrentUser, projectId: string, module: ModuleName = "DELIVERY"): Promise<boolean> {
  if (!aiAssistantEnabled()) return false;
  const [pm, access] = await Promise.all([isProjectPm(user, projectId), getModuleAccess(projectId, module)]);
  return canUseAiAssistant(user.role, pm, access);
}
