import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";
import { AlertsList } from "./alerts-list";

export const dynamic = "force-dynamic";

export default async function AlertsPage() {
  const user = await requireUser();
  const rows = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { project: { select: { name: true } } },
  });

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-4xl">
        <PageHero icon={ICONS.bell} title="Alerts" subtitle="Things that needed you straight away. Your 100 most recent." />
        <AlertsList
          alerts={rows.map((r) => ({
            id: r.id,
            type: r.type,
            title: r.title,
            body: r.body,
            href: r.href,
            projectName: r.project?.name ?? null,
            createdAt: r.createdAt.toISOString(),
            read: !!r.readAt,
            emailed: !!r.emailedAt,
          }))}
        />
      </DashboardPage>
    </AppShell>
  );
}
