import { Sidebar } from "./sidebar";
import { countToday } from "@/lib/my-day";
import { prisma } from "@/lib/prisma";
import type { CurrentUser } from "@/lib/rbac";
import { DELIVERY_MANAGER_ROLE } from "@/lib/staffing-core";

export async function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  // countToday already returns 0 for roles outside ADMIN/TPM/PM
  // without querying, so no extra role check needed here. The Person lookup
  // just decides whether "My Engagement" is worth showing in the sidebar for
  // this user — the page itself has no role restriction at all.
  const [reminderCount, person, alertCount] = await Promise.all([
    countToday(user),
    // Also: is this person a Delivery Manager on any project now (shows "My projects").
    prisma.person.findUnique({
      where: { userId: user.id },
      select: {
        id: true,
        _count: {
          select: {
            engagements: {
              where: {
                role: { key: DELIVERY_MANAGER_ROLE },
                project: { deletedAt: null },
                OR: [{ endDate: null }, { endDate: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } }],
              },
            },
          },
        },
      },
    }),
    prisma.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);

  return (
    <div className="flex flex-col md:flex-row min-h-screen bg-slate-50">
      <div className="contents print:hidden">
        <Sidebar user={user} reminderCount={reminderCount} alertCount={alertCount} hasLinkedPerson={!!person} oversees={(person?._count.engagements ?? 0) > 0} />
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}
