"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, writeAudit } from "@/lib/rbac";
import { FALLBACK_OWNER_ROLE, isProjectType } from "@/lib/schedule";
import { roleKeyFromName } from "@/lib/staffing-core";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

async function requireAdmin() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) throw new UserError("Only a Super Admin can change the role list.");
  return user;
}

function cleanName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new UserError("Give the role a name.");
  if (name.length > 60) throw new UserError("Keep the role name under 60 characters.");
  return name;
}

async function assertNameFree(name: string, exceptId?: string) {
  const clash = await prisma.projectRole.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } });
  if (clash) throw new UserError(`There's already a role called "${name}".`);
}

function cleanTypes(types: string[]): string[] {
  if (!types.every(isProjectType)) throw new UserError("Unknown project type.");
  return Array.from(new Set(types));
}

function revalidateRoles() {
  revalidatePath("/settings/project-roles");
  revalidatePath("/settings/checklist-template");
}

export async function createProjectRole(input: { name: string; projectTypes: string[] }) {
  const user = await requireAdmin();
  const name = cleanName(input.name);
  await assertNameFree(name);
  const existing = await prisma.projectRole.findMany({ select: { key: true, order: true } });
  const key = roleKeyFromName(name, existing.map((r) => r.key));
  const order = Math.max(0, ...existing.map((r) => r.order)) + 10;
  const role = await prisma.projectRole.create({ data: { key, name, projectTypes: cleanTypes(input.projectTypes), order } });
  await writeAudit({ actor: user, action: "create", entityType: "ProjectRole", entityId: role.id, summary: `Added the project role "${name}"` });
  revalidateRoles();
}

export async function updateProjectRole(id: string, input: Partial<{ name: string; projectTypes: string[]; isActive: boolean }>) {
  const user = await requireAdmin();
  const role = await prisma.projectRole.findUniqueOrThrow({ where: { id } });
  const name = input.name !== undefined ? cleanName(input.name) : undefined;
  if (name !== undefined && name !== role.name) await assertNameFree(name, id);
  // The Project Manager takes every unfilled role's checklist items, so it can't go.
  if (input.isActive === false && role.key === FALLBACK_OWNER_ROLE) throw new UserError(`${role.name} can't be retired: it takes the items of every role nobody fills.`);

  await prisma.projectRole.update({
    where: { id },
    data: {
      ...(name !== undefined ? { name } : {}),
      ...(input.projectTypes !== undefined ? { projectTypes: cleanTypes(input.projectTypes) } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    },
  });
  const what =
    name !== undefined && name !== role.name
      ? `Renamed the project role "${role.name}" to "${name}"`
      : input.isActive !== undefined
        ? `${input.isActive ? "Restored" : "Retired"} the project role "${role.name}"`
        : `Changed which project types start with "${role.name}"`;
  await writeAudit({ actor: user, action: "update", entityType: "ProjectRole", entityId: id, summary: what });
  revalidateRoles();
}

/** Swaps a role with its neighbour in the list order. */
export async function moveProjectRole(id: string, direction: "up" | "down") {
  await requireAdmin();
  const roles = await prisma.projectRole.findMany({ orderBy: [{ order: "asc" }, { name: "asc" }], select: { id: true, order: true } });
  const i = roles.findIndex((r) => r.id === id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= roles.length) return;
  // Renumber everything so ties from equal orders can't make a move a no-op.
  const reordered = [...roles];
  [reordered[i], reordered[j]] = [reordered[j], reordered[i]];
  await prisma.$transaction(reordered.map((r, n) => prisma.projectRole.update({ where: { id: r.id }, data: { order: (n + 1) * 10 } })));
  revalidateRoles();
}
