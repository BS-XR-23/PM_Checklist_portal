"use server";

import { syncStaffingAccessForUser } from "@/lib/staffing-access";
import * as XLSX from "xlsx";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, writeAudit } from "@/lib/rbac";
import { canManagePersonRegistry } from "@/lib/resourcing-rbac";
import { normalizeEmail, isValidEmail } from "@/lib/user-rules";

/** Blank → null; otherwise a valid, normalized email that no other Person already uses. */
async function checkedPersonEmail(raw: string | undefined, exceptPersonId?: string): Promise<string | null> {
  if (!raw?.trim()) return null;
  const email = normalizeEmail(raw);
  const clash = await prisma.person.findFirst({ where: { email: { equals: email, mode: "insensitive" }, ...(exceptPersonId ? { id: { not: exceptPersonId } } : {}) } });
  if (clash) throw new Error(`${clash.name} already uses ${email}.`);
  return email;
}

async function requirePersonAdmin() {
  const user = await requireUser();
  if (!canManagePersonRegistry(user.role)) throw new Error("Only an Admin can manage the People registry.");
  return user;
}

export async function createPerson(input: {
  name: string;
  title?: string;
  email?: string;
  phone?: string;
  userId?: string;
  competencyId?: string;
}) {
  const admin = await requirePersonAdmin();
  if (!input.name.trim()) throw new Error("Name is required.");

  if (input.userId) {
    const existingLink = await prisma.person.findUnique({ where: { userId: input.userId } });
    if (existingLink) throw new Error("That portal account is already linked to another Person record.");
  }
  const email = await checkedPersonEmail(input.email);

  const created = await prisma.person.create({
    data: {
      name: input.name.trim(),
      title: input.title?.trim() || null,
      email,
      phone: input.phone?.trim() || null,
      userId: input.userId || null,
      competencyId: input.competencyId || null,
    },
  });

  await writeAudit({ actor: admin, action: "create", entityType: "Person", entityId: created.id, summary: `Created Person "${created.name}"` });
  revalidatePath("/admin/people");
}

export async function updatePerson(
  personId: string,
  input: {
    name?: string;
    title?: string;
    email?: string;
    phone?: string;
    userId?: string | null;
    competencyId?: string | null;
  }
) {
  const admin = await requirePersonAdmin();
  const existing = await prisma.person.findUniqueOrThrow({ where: { id: personId } });

  if (input.userId) {
    const existingLink = await prisma.person.findUnique({ where: { userId: input.userId } });
    if (existingLink && existingLink.id !== personId) throw new Error("That portal account is already linked to another Person record.");
  }
  if (input.name !== undefined && !input.name.trim()) throw new Error("Name can't be blank.");
  const email = input.email !== undefined ? await checkedPersonEmail(input.email, personId) : undefined;

  await prisma.person.update({
    where: { id: personId },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.title !== undefined ? { title: input.title.trim() || null } : {}),
      ...(email !== undefined ? { email } : {}),
      ...(input.phone !== undefined ? { phone: input.phone.trim() || null } : {}),
      ...(input.userId !== undefined ? { userId: input.userId || null } : {}),
      ...(input.competencyId !== undefined ? { competencyId: input.competencyId || null } : {}),
    },
  });

  await writeAudit({ actor: admin, action: "update", entityType: "Person", entityId: personId, summary: `Updated Person "${existing.name}"` });
  // A changed account link moves staffing-plan access from the old account to the new one.
  const newUserId = input.userId === undefined ? existing.userId : input.userId || null;
  if (newUserId !== existing.userId) {
    if (existing.userId) await syncStaffingAccessForUser(existing.userId);
    if (newUserId) await syncStaffingAccessForUser(newUserId);
  }
  revalidatePath("/admin/people");
  revalidatePath("/admin/users");
}

type ImportRow = { name: string; title: string; email: string; phone: string; competency: string };

const IMPORT_HEADER_ALIASES: Record<string, keyof ImportRow> = {
  name: "name",
  "full name": "name",
  title: "title",
  role: "title",
  email: "email",
  "email address": "email",
  phone: "phone",
  "phone number": "phone",
  competency: "competency",
  level: "competency",
};

function parseImportRows(buffer: ArrayBuffer): ImportRow[] {
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

  return raw
    .map((rawRow) => {
      const row: Partial<ImportRow> = {};
      for (const [key, value] of Object.entries(rawRow)) {
        const field = IMPORT_HEADER_ALIASES[key.trim().toLowerCase()];
        if (field) row[field] = String(value).trim();
      }
      return { name: row.name ?? "", title: row.title ?? "", email: row.email ?? "", phone: row.phone ?? "", competency: row.competency ?? "" };
    })
    .filter((r) => r.name !== "");
}

/** CSV/XLSX bulk import — matches Competency by name (case-insensitive), skips rows whose email already exists. */
export async function importPeopleCsv(formData: FormData): Promise<{ importedCount: number; skippedDuplicateCount: number; unmatchedCompetencyCount: number; invalidEmailCount: number }> {
  const admin = await requirePersonAdmin();

  const file = formData.get("file");
  if (!(file instanceof Blob)) throw new Error("No file uploaded.");
  const buffer = await file.arrayBuffer();
  const rows = parseImportRows(buffer);
  if (rows.length === 0) throw new Error("No rows found — check the file has a Name column.");

  const [existingPeople, competencies] = await Promise.all([prisma.person.findMany({ select: { email: true } }), prisma.competency.findMany()]);
  const existingEmails = new Set(existingPeople.filter((p) => p.email).map((p) => p.email!.toLowerCase()));
  const competencyByLevel = new Map(competencies.map((c) => [c.level.toLowerCase(), c.id]));

  let importedCount = 0;
  let skippedDuplicateCount = 0;
  let unmatchedCompetencyCount = 0;
  let invalidEmailCount = 0;
  const seenEmailsInBatch = new Set<string>();

  for (const row of rows) {
    if (row.email && !isValidEmail(row.email)) {
      invalidEmailCount++;
      row.email = "";
    }
    const emailKey = row.email.toLowerCase();
    if (row.email && (existingEmails.has(emailKey) || seenEmailsInBatch.has(emailKey))) {
      skippedDuplicateCount++;
      continue;
    }
    if (row.email) seenEmailsInBatch.add(emailKey);

    const competencyId = row.competency ? competencyByLevel.get(row.competency.toLowerCase()) : undefined;
    if (row.competency && !competencyId) unmatchedCompetencyCount++;

    await prisma.person.create({
      data: {
        name: row.name,
        title: row.title || null,
        email: row.email ? row.email.toLowerCase() : null,
        phone: row.phone || null,
        competencyId: competencyId ?? null,
      },
    });
    importedCount++;
  }

  await writeAudit({ actor: admin, action: "create", entityType: "Person", entityId: "bulk-import", summary: `Imported ${importedCount} people from a file` });
  revalidatePath("/admin/people");
  return { importedCount, skippedDuplicateCount, unmatchedCompetencyCount, invalidEmailCount };
}

export async function deletePerson(personId: string) {
  const admin = await requirePersonAdmin();
  const existing = await prisma.person.findUniqueOrThrow({ where: { id: personId }, include: { _count: { select: { sprintAllocations: true } } } });
  // Deleting a Person cascades to their SprintAllocation rows — the logged
  // hours sprint actuals and cost are built from. Refuse rather than quietly
  // rewrite closed sprints; engagements and owned items are fine to drop
  // (the UI confirms with their counts first).
  if (existing._count.sprintAllocations > 0) {
    throw new Error(`${existing.name} has hours logged on ${existing._count.sprintAllocations} sprint(s), so they can't be deleted.`);
  }

  await prisma.person.delete({ where: { id: personId } });
  // Their staffing rows went with them, and so does the access those gave.
  if (existing.userId) await syncStaffingAccessForUser(existing.userId);

  await writeAudit({ actor: admin, action: "delete", entityType: "Person", entityId: personId, summary: `Deleted Person "${existing.name}"` });
  revalidatePath("/admin/people");
}
