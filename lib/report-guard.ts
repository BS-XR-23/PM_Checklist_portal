import "server-only";
import { getCurrentUser, getModuleAccess, isProjectPm, meetsLevel, type CurrentUser } from "@/lib/rbac";
import { canGenerateReports, canViewReports } from "@/lib/report-access";

// Server-side checks for the Reports tab, its actions and its download
// routes (the rules themselves are in lib/report-access.ts).

export async function reportRights(user: CurrentUser, projectId: string): Promise<{ canView: boolean; canGenerate: boolean }> {
  const pm = await isProjectPm(user, projectId);
  return {
    canView: canViewReports(user.role, pm),
    canGenerate: canGenerateReports(user.role, pm, await getModuleAccess(projectId, "PM_CHECKLIST")),
  };
}

/** For download routes: the user, or null (the route answers 404) if they can't see this project's reports. */
export async function reportDownloader(projectId: string): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  // Any module access means the user is on the project (getModuleAccess is NONE otherwise).
  if (!meetsLevel(await getModuleAccess(projectId, "DASHBOARD"), "READ_LIMITED")) return null;
  return (await reportRights(user, projectId)).canView ? user : null;
}
