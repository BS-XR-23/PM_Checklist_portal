import { redirect, notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";
import { AuditLogTable } from "@/components/rbac/audit-log-table";
import { canViewPresales } from "@/lib/presales-pipeline";

export const dynamic = "force-dynamic";

// Same view roles as the rest of Presales (app/presales/page.tsx,
// app/presales/[id]/page.tsx) — PROGRAM_MANAGER already has read access to
// everything presales-related, unlike the stricter Project activity log.

export default async function PresalesActivityPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await requireUser();
  if (!canViewPresales(user)) redirect("/projects");

  const presales = await prisma.presalesProject.findUnique({
    where: { id: params.id },
    include: {
      decisions: { select: { id: true } },
      actionItems: { select: { id: true } },
      checklistItems: { select: { id: true } },
    },
  });
  if (!presales || presales.deletedAt) notFound();

  // Presales audit rows always have projectId: null (writeAudit() omits it
  // throughout app/presales/actions.ts and the [id]/*-actions.ts files,
  // since a PresalesProject isn't a real Project) — filter by entityType/
  // entityId instead. A decision/action-item/checklist row that's since
  // been deleted won't have its id here anymore, so its audit history
  // drops out of the feed once the row itself is gone — acceptable for a
  // recent-activity view, not a permanent record.
  const childIds = [...presales.decisions, ...presales.actionItems, ...presales.checklistItems].map((x) => x.id);
  const logs = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entityType: "PresalesProject", entityId: presales.id },
        { entityType: { in: ["PresalesDecisionItem", "PresalesActionItem", "PresalesChecklistItem"] }, entityId: { in: childIds } },
      ],
    },
    include: { actor: true },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-3xl">
        <PageHero
          icon={ICONS.activity}
          title="Activity"
          back={{ href: `/presales/${presales.id}`, label: presales.name }}
          subtitle="Every write to this opportunity — decisions, action items, checklist edits, and stage/owner changes — who made it, and when."
        />
        <AuditLogTable
          rows={logs.map((l) => ({
            id: l.id,
            actorName: l.actor.name,
            actorRole: l.actorRole,
            action: l.action,
            entityType: l.entityType,
            summary: l.summary,
            isOverride: l.isOverride,
            createdAt: l.createdAt,
            diff: l.diff,
          }))}
        />
      </DashboardPage>
    </AppShell>
  );
}
