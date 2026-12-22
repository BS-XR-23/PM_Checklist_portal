import "server-only";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit, type CurrentUser } from "@/lib/rbac";
import { CLIENT_NAME_MAX, cleanClientName, clientNameKey, mergedNotes, similarClientNames, validateClientName, validateContact, type ContactInput } from "@/lib/client-core";
import { UserError } from "@/lib/user-error";

// Client records (roadmap P1.1, ROADMAP_PLAN.md A1). Projects and presales
// deals point at a Client through clientId and keep a copy of its name in
// their own `client` text, which reports, exports, emails and lists still
// read. Everything that sets a client goes through linkClient, and renames
// and merges rewrite the copies, so the two never drift apart. A later
// release can switch the readers to the record and drop the text.

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * The client a typed name refers to: the existing record with the same name
 * key, or a new one. Returns what to store on the project or deal: the
 * record's id and its name (so "acme" typed by hand is stored as "Acme").
 */
export async function linkClient(db: Db, raw: string | null | undefined): Promise<{ clientId: string | null; client: string | null }> {
  const name = cleanClientName(raw);
  if (!name) return { clientId: null, client: null };
  if (name.length > CLIENT_NAME_MAX) throw new UserError(`Keep the client's name under ${CLIENT_NAME_MAX} characters.`);
  const nameKey = clientNameKey(name);
  const record = await db.client.upsert({ where: { nameKey }, create: { name, nameKey }, update: {}, select: { id: true, name: true } });
  return { clientId: record.id, client: record.name };
}

/** Every client's name, for the client picker's suggestions. */
export async function clientNames(): Promise<string[]> {
  const rows = await prisma.client.findMany({ select: { name: true }, orderBy: { name: "asc" } });
  return rows.map((r) => r.name);
}

/** Rewrites the name copies on everything linked to a client. */
async function syncCopies(db: Db, clientIds: string[], name: string, targetId: string) {
  const where = { clientId: { in: clientIds } };
  const [projects, deals] = await Promise.all([
    db.project.updateMany({ where, data: { clientId: targetId, client: name } }),
    db.presalesProject.updateMany({ where, data: { clientId: targetId, client: name } }),
  ]);
  return { projects: projects.count, deals: deals.count };
}

/**
 * Adds a client. A name that looks like an existing client ("Akij Ceramic"
 * when "Akij Ceramics" exists) is refused until the person confirms it's a
 * different company (`differentCompany`).
 */
export async function createClient(input: { name: string; industry: string; differentCompany?: boolean }, actor: CurrentUser): Promise<{ id: string }> {
  const name = validateClientName(input.name);
  const nameKey = clientNameKey(name);
  const existing = await prisma.client.findUnique({ where: { nameKey }, select: { name: true } });
  if (existing) throw new UserError(`There's already a client called "${existing.name}".`);
  if (!input.differentCompany) {
    const similar = similarClientNames(name, await clientNames());
    if (similar.length) throw new UserError(`This looks like ${similar.map((n) => `"${n}"`).join(" or ")}. Use that client, or tick "It's a different company" to add it anyway.`);
  }
  const row = await prisma.client.create({ data: { name, nameKey, industry: cleanClientName(input.industry) || null }, select: { id: true } });
  await writeAudit({ actor, action: "create", entityType: "Client", entityId: row.id, summary: `Added client "${name}"` });
  return row;
}

/** Saves a client's details. A new name is copied onto its projects and deals. */
export async function updateClient(id: string, input: { name?: string; industry?: string; notes?: string }, actor: CurrentUser): Promise<void> {
  const before = await prisma.client.findUniqueOrThrow({ where: { id } });
  const data: Prisma.ClientUpdateInput = {};
  const changes: string[] = [];
  if (input.name !== undefined) {
    const name = validateClientName(input.name);
    if (name !== before.name) {
      const nameKey = clientNameKey(name);
      if (nameKey !== before.nameKey) {
        const other = await prisma.client.findUnique({ where: { nameKey }, select: { id: true, name: true } });
        if (other && other.id !== id) throw new UserError(`There's already a client called "${other.name}". Merge the two instead.`);
      }
      Object.assign(data, { name, nameKey });
      changes.push(`renamed "${before.name}" to "${name}"`);
    }
  }
  if (input.industry !== undefined && (cleanClientName(input.industry) || null) !== before.industry) {
    data.industry = cleanClientName(input.industry) || null;
    changes.push("industry");
  }
  if (input.notes !== undefined && (input.notes.trim() || null) !== before.notes) {
    if (input.notes.length > 8000) throw new UserError("Keep the notes under 8,000 characters.");
    data.notes = input.notes.trim() || null;
    changes.push("notes");
  }
  if (changes.length === 0) return;

  const copied = await prisma.$transaction(async (tx) => {
    const after = await tx.client.update({ where: { id }, data, select: { name: true } });
    return after.name !== before.name ? syncCopies(tx, [id], after.name, id) : null;
  });
  await writeAudit({
    actor,
    action: "update",
    entityType: "Client",
    entityId: id,
    summary: `Updated client "${before.name}": ${changes.join(", ")}${copied ? ` (name updated on ${copied.projects} project(s) and ${copied.deals} deal(s))` : ""}`,
    diff: { before: { name: before.name, industry: before.industry }, changes: { name: data.name, industry: data.industry } } as Prisma.InputJsonValue,
  });
}

/** Removes a client nothing points at. */
export async function deleteClient(id: string, actor: CurrentUser): Promise<void> {
  const c = await prisma.client.findUniqueOrThrow({ where: { id }, select: { name: true, _count: { select: { projects: true, presalesProjects: true } } } });
  if (c._count.projects + c._count.presalesProjects > 0) throw new UserError("This client still has projects or deals. Merge it into another client instead.");
  await prisma.client.delete({ where: { id } });
  await writeAudit({ actor, action: "delete", entityType: "Client", entityId: id, summary: `Deleted client "${c.name}"` });
}

/**
 * Merges clients into one: their projects, deals and contacts move to the
 * target, every linked project and deal takes the target's name, the notes
 * are combined and the merged records are removed.
 */
export async function mergeClients(targetId: string, sourceIds: string[], actor: CurrentUser): Promise<{ projects: number; deals: number }> {
  const ids = Array.from(new Set(sourceIds.filter((s) => s && s !== targetId)));
  if (ids.length === 0) throw new UserError("Pick at least one other client to merge.");
  const result = await prisma.$transaction(async (tx) => {
    const target = await tx.client.findUniqueOrThrow({ where: { id: targetId } });
    const sources = await tx.client.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "asc" } });
    if (sources.length !== ids.length) throw new UserError("One of those clients no longer exists. Reload and try again.");
    const copied = await syncCopies(tx, [targetId, ...ids], target.name, targetId);
    await tx.clientContact.updateMany({ where: { clientId: { in: ids } }, data: { clientId: targetId } });
    await tx.client.update({
      where: { id: targetId },
      data: { industry: target.industry ?? sources.find((s) => s.industry)?.industry ?? null, notes: mergedNotes(target, sources) },
    });
    await tx.client.deleteMany({ where: { id: { in: ids } } });
    return { ...copied, target: target.name, merged: sources.map((s) => s.name) };
  });
  await writeAudit({
    actor,
    action: "update",
    entityType: "Client",
    entityId: targetId,
    summary: `Merged ${result.merged.map((n) => `"${n}"`).join(", ")} into client "${result.target}" (${result.projects} project(s) and ${result.deals} deal(s) now use that name)`,
    diff: { merged: result.merged, into: result.target } as Prisma.InputJsonValue,
  });
  return { projects: result.projects, deals: result.deals };
}

export async function saveContact(clientId: string, contactId: string | null, input: ContactInput, actor: CurrentUser): Promise<void> {
  const data = validateContact(input);
  const client = await prisma.client.findUniqueOrThrow({ where: { id: clientId }, select: { name: true } });
  if (contactId) {
    const n = await prisma.clientContact.updateMany({ where: { id: contactId, clientId }, data });
    if (n.count === 0) throw new UserError("That contact no longer exists. Reload and try again.");
  } else {
    await prisma.clientContact.create({ data: { clientId, ...data } });
  }
  await writeAudit({ actor, action: contactId ? "update" : "create", entityType: "ClientContact", entityId: contactId, summary: `${contactId ? "Updated" : "Added"} contact ${data.name} at client "${client.name}"` });
}

export async function removeContact(clientId: string, contactId: string, actor: CurrentUser): Promise<void> {
  const c = await prisma.clientContact.findFirst({ where: { id: contactId, clientId }, select: { name: true, client: { select: { name: true } } } });
  if (!c) return;
  await prisma.clientContact.delete({ where: { id: contactId } });
  await writeAudit({ actor, action: "delete", entityType: "ClientContact", entityId: contactId, summary: `Removed contact ${c.name} from client "${c.client.name}"` });
}
