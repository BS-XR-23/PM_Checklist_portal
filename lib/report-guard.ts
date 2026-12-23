import "server-only";
import { getCurrentUser, getModuleAccess, isProjectPm, meetsLevel, seesContractMoney, type CurrentUser } from "@/lib/rbac";
import { canGenerateReports, canViewReports } from "@/lib/report-access";

// Server-side checks for the Reports tab, its actions and its download
// routes (the rules themselves are in lib/report-access.ts).

export async function reportRights(user: CurrentUser, projectId: string): Promise<{ canView: boolean; canGenerate: boolean }> {
  const pm = await isProjectPm(user, projectId);
  return {
    canView: canViewReports(user, pm),
    canGenerate: canGenerateReports(user, pm, await getModuleAccess(projectId, "PM_CHECKLIST")),
  };
}

/**
 * The closing report carries the contract value and payments, so it needs
 * money on the project: Read full on the Dashboard and on Milestones &
 * Payments (Sees money, or the project's PM), the same rule the
 * Dashboard's money card follows.
 */
export async function seesProjectMoney(projectId: string): Promise<boolean> {
  const [dashboard, milestones] = await Promise.all([getModuleAccess(projectId, "DASHBOARD"), getModuleAccess(projectId, "MILESTONES")]);
  return meetsLevel(dashboard, "READ_FULL") && seesContractMoney(milestones);
}

/** For download routes: the user, or null (the route answers 404) if they can't see this project's reports. */
export async function reportDownloader(projectId: string): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  // Any module access means the user is on the project (getModuleAccess is NONE otherwise).
  if (!meetsLevel(await getModuleAccess(projectId, "DASHBOARD"), "READ_LIMITED")) return null;
  return (await reportRights(user, projectId)).canView ? user : null;
}
