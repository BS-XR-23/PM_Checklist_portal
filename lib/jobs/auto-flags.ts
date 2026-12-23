import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/rbac";
import { getSystemActor } from "@/lib/system-actor";
import { notify, projectPmUserIds } from "@/lib/notify";
import { toSprintsForTotals } from "@/lib/calculations";
import { deliveryIndices } from "@/lib/project-health";
import { isUrgentDependency } from "@/lib/dependencies";
import {
  LOW_SPI_KEY,
  addDays,
  dependencyFlagKey,
  dependencyNeedsChasing,
  invoiceFlagKey,
  lowSpiFlag,
  lowSpiRisk,
  milestoneNeedsInvoice,
} from "@/lib/auto-flags-core";

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** The project's first PM as a Person, to own the action items the portal raises. */
export async function pmPersonId(projectId: string): Promise<string | null> {
  const m = await prisma.projectMembership.findFirst({
    where: { projectId, accessRole: "PM", user: { isActive: true, person: { isNot: null } } },
    select: { user: { select: { person: { select: { id: true } } } } },
  });
  return m?.user.person?.id ?? null;
}

type Counts = { risks: number; actions: number; resolved: number };

async function nextOrder(model: "risk" | "action", projectId: string): Promise<number> {
  const agg =
    model === "risk"
      ? await prisma.riskItem.aggregate({ where: { projectId }, _max: { order: true } })
      : await prisma.actionItem.aggregate({ where: { projectId }, _max: { order: true } });
  return (agg._max.order ?? 0) + 1;
}

async function raiseAction(
  projectId: string,
  autoKey: string,
  data: { description: string; dueDate: Date; notes: string },
  alert: { title: string; body: string } | null,
  counts: Counts
): Promise<void> {
  const actor = await getSystemActor();
  try {
    const created = await prisma.actionItem.create({
      data: { projectId, autoKey, order: await nextOrder("action", projectId), ownerPersonId: await pmPersonId(projectId), ...data },
    });
    counts.actions++;
    await writeAudit({ actor, projectId, action: "create", entityType: "ActionItem", entityId: created.id, summary: `Raised action item automatically: ${data.description.slice(0, 100)}` });
    if (alert) {
      await notify({ userIds: await projectPmUserIds(projectId), projectId, type: "AUTO_FLAG", ...alert, href: `/projects/${projectId}/decisions`, dedupeKey: `auto-flag:${autoKey}` });
    }
  } catch (err) {
    if (!isUniqueViolation(err)) throw err; // already raised
  }
}

/** Marks an auto-raised action item Done once its cause is gone (the PM's own status wins if already Done). */
async function resolveAction(projectId: string, autoKey: string, why: string, counts: Counts): Promise<void> {
  const item = await prisma.actionItem.findUnique({ where: { projectId_autoKey: { projectId, autoKey } } });
  if (!item || item.status === "Done") return;
  await prisma.actionItem.update({ where: { id: item.id }, data: { status: "Done", notes: [item.notes, why].filter(Boolean).join("\n") } });
  counts.resolved++;
  await writeAudit({ actor: await getSystemActor(), projectId, action: "update", entityType: "ActionItem", entityId: item.id, summary: `Closed action item automatically: ${why}` });
}

async function flagProject(projectId: string, today: Date, counts: Counts): Promise<void> {
  const [sprints, dependencies, milestones, openAutoActions] = await Promise.all([
    prisma.sprint.findMany({ where: { projectId }, orderBy: { startDate: "asc" }, include: { tasks: true } }),
    prisma.dependencyItem.findMany({ where: { projectId } }),
    prisma.milestone.findMany({ where: { projectId }, select: { id: true, name: true, status: true, payment: { select: { paymentPct: true, invoiceStatus: true } } } }),
    prisma.actionItem.findMany({ where: { projectId, autoKey: { not: null }, status: { not: "Done" } }, select: { autoKey: true } }),
  ]);

  // 1. Schedule risk from SPI.
  const spi = lowSpiFlag(deliveryIndices(toSprintsForTotals(sprints)).spiHistory);
  if (spi) {
    const risk = lowSpiRisk(spi);
    try {
      const created = await prisma.riskItem.create({
        data: { projectId, autoKey: LOW_SPI_KEY, order: await nextOrder("risk", projectId), dateRaised: addDays(today, 0), ownerPersonId: await pmPersonId(projectId), ...risk },
      });
      counts.risks++;
      await writeAudit({ actor: await getSystemActor(), projectId, action: "create", entityType: "RiskItem", entityId: created.id, summary: `Raised risk automatically: ${risk.description}` });
      await notify({
        userIds: await projectPmUserIds(projectId),
        projectId,
        type: "AUTO_FLAG",
        title: `Schedule risk raised: SPI ${spi.spi.toFixed(2)}`,
        body: risk.description,
        href: `/projects/${projectId}/risks?item=${created.id}`,
        dedupeKey: `auto-flag:${LOW_SPI_KEY}`,
      });
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Already raised: keep the open risk's wording current.
      await prisma.riskItem.updateMany({ where: { projectId, autoKey: LOW_SPI_KEY, status: { in: ["Open", "Monitoring"] } }, data: { description: risk.description } });
    }
  }

  // 2. Chase overdue dependencies.
  const wanted = new Set<string>();
  for (const dep of dependencies) {
    if (!dependencyNeedsChasing(dep, today)) continue;
    const key = dependencyFlagKey(dep);
    wanted.add(key);
    const who = dep.responsible?.trim() || "the responsible party";
    await raiseAction(
      projectId,
      key,
      { description: `Chase ${who} for: ${dep.description.slice(0, 200)}`, dueDate: addDays(today, 2), notes: "Raised automatically: this dependency is past its expected date." },
      // Urgent ones already get an overdue alert (lib/jobs/overdue-alerts.ts).
      isUrgentDependency(dep) ? null : { title: `Dependency to chase: ${dep.description.slice(0, 80)}`, body: `Waiting on ${who}; an action item was added to the Decisions tab.` },
      counts
    );
  }

  // 3. Raise invoices for completed milestones.
  for (const m of milestones) {
    if (!milestoneNeedsInvoice(m)) continue;
    const key = invoiceFlagKey(m.id);
    wanted.add(key);
    await raiseAction(
      projectId,
      key,
      {
        description: `Raise the invoice for milestone "${m.name}" (${m.payment!.paymentPct}% of contract)`,
        dueDate: addDays(today, 3),
        notes: "Raised automatically: the milestone is complete and its payment is Not Invoiced.",
      },
      { title: `Invoice to raise: ${m.name}`, body: `The milestone is complete and its ${m.payment!.paymentPct}% payment hasn't been invoiced.` },
      counts
    );
  }

  // Close auto action items whose cause has gone away.
  for (const a of openAutoActions) {
    const key = a.autoKey as string;
    if (wanted.has(key)) continue;
    if (key.startsWith("dependency:")) await resolveAction(projectId, key, "Closed automatically: the dependency was received or re-forecast.", counts);
    else if (key.startsWith("invoice:")) await resolveAction(projectId, key, "Closed automatically: the payment is now marked Invoiced.", counts);
  }
}

/** Daily job: raises (and closes) automatic risks and action items on every active project. */
export async function runAutoFlags(today: Date = new Date()): Promise<string> {
  const projects = await prisma.project.findMany({ where: { status: "ACTIVE", deletedAt: null }, select: { id: true } });
  const counts: Counts = { risks: 0, actions: 0, resolved: 0 };
  for (const p of projects) await flagProject(p.id, today, counts);
  return `Checked ${projects.length} project(s): ${counts.risks} risk(s) and ${counts.actions} action item(s) raised, ${counts.resolved} closed.`;
}
