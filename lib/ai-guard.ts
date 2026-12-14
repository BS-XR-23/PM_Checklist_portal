import "server-only";
import { getModuleAccess, isProjectPm, type CurrentUser } from "@/lib/rbac";
import { aiAssistantEnabled, canUseAiAssistant } from "@/lib/ai-access";

// Server-side check for the AI assistant's pages and actions (the rule itself
// is in lib/ai-access.ts).
export async function aiAssistantAllowed(user: CurrentUser, projectId: string): Promise<boolean> {
  if (!aiAssistantEnabled()) return false;
  const [pm, delivery] = await Promise.all([isProjectPm(user, projectId), getModuleAccess(projectId, "DELIVERY")]);
  return canUseAiAssistant(user.role, pm, delivery);
}
