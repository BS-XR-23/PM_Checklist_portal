"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireModuleAccess, requireUser } from "@/lib/rbac";
import { canViewPresales } from "@/lib/presales-pipeline";
import { canViewPersonRegistry } from "@/lib/resourcing-rbac";
import { MAX_VIEWS, isForOneProject, isProjectList, isSavedViewList, readViewState, sameViewName, viewName, type SavedViewList } from "@/lib/saved-views-core";
import { UserError } from "@/lib/user-error";

// A saved view is a personal preference, like the email settings: everyone who
// can open the list can keep some, read-only roles too, and nothing goes to
// the Audit Log. Every query here is limited to the signed-in person's own.

export type SaveResult = { ok: true; id: string } | { ok: false; error: string; nameTaken?: boolean };

/** The signed-in person, once they may open this list. */
async function requireList(list: SavedViewList, projectId: string | null) {
  if (!isSavedViewList(list)) throw new UserError("No such list.");
  const user = await requireUser();
  if (isProjectList(list)) {
    if (typeof projectId !== "string" || !projectId) throw new UserError("No such project.");
    await requireModuleAccess(projectId, list === "tasks" ? "DELIVERY" : "RISK_REGISTER", "READ_LIMITED");
  } else if (!(list === "presales" ? canViewPresales(user.role) : canViewPersonRegistry(user.role))) {
    throw new UserError("You can't open this list.");
  }
  return user;
}

function refresh(list: SavedViewList, projectId: string | null) {
  revalidatePath({ tasks: `/projects/${projectId}/delivery/tasks`, risks: `/projects/${projectId}/risks`, presales: "/presales", people: "/admin/people" }[list]);
}

/** The views this person sees on this page: for everywhere, and this project's. */
const visible = (userId: string, list: SavedViewList, projectId: string | null) => ({
  userId,
  list,
  OR: [{ projectId: null }, ...(isProjectList(list) && projectId ? [{ projectId }] : [])],
});

/** Saves the filters as a new view, or over the one with the same name when `replace` is set. */
export async function saveView(list: SavedViewList, projectId: string | null, input: { name: string; state: unknown; replace?: boolean }): Promise<SaveResult> {
  const user = await requireList(list, projectId);
  let name: string;
  try {
    name = viewName(input?.name);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
  const state = readViewState(list, input.state);
  const scope = isForOneProject(list, state) ? projectId : null;

  const result = await prisma.$transaction(async (tx): Promise<SaveResult> => {
    // One save at a time per person, so a double click can't make two of the same name.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
    const mine = await tx.savedView.findMany({ where: visible(user.id, list, projectId), select: { id: true, name: true, projectId: true, isDefault: true } });
    // A view of this project and one for everywhere can share a name: prefer the one this would replace in place.
    const named = mine.filter((v) => sameViewName(v.name, name));
    const same = named.find((v) => v.projectId === scope) ?? named[0];
    if (same) {
      if (!input.replace) return { ok: false, error: `You already have a view called "${same.name}".`, nameTaken: true };
      // Moving between this project and everywhere, it takes over as the opening view there too.
      if (same.isDefault && same.projectId !== scope) await tx.savedView.updateMany({ where: { userId: user.id, list, projectId: scope }, data: { isDefault: false } });
      await tx.savedView.update({ where: { id: same.id }, data: { name, state, projectId: scope } });
      return { ok: true, id: same.id };
    }
    if ((await tx.savedView.count({ where: { userId: user.id, list } })) >= MAX_VIEWS) return { ok: false, error: `You have ${MAX_VIEWS} views on this list. Delete one first.` };
    const made = await tx.savedView.create({ data: { userId: user.id, list, projectId: scope, name, state } });
    return { ok: true, id: made.id };
  });
  if (result.ok) refresh(list, projectId);
  return result;
}

/** Makes the list open with this view, or (on = false) stops it doing so. */
export async function setOpeningView(list: SavedViewList, projectId: string | null, viewId: string, on: boolean): Promise<void> {
  const user = await requireList(list, projectId);
  await prisma.$transaction(async (tx) => {
    const view = await tx.savedView.findFirst({ where: { ...visible(user.id, list, projectId), id: String(viewId) }, select: { id: true, projectId: true } });
    if (!view) return;
    // A view of this project only takes over here; one for everywhere takes
    // over from both, or it wouldn't be the one this page opens with.
    if (on) await tx.savedView.updateMany({ where: view.projectId ? { userId: user.id, list, projectId: view.projectId } : visible(user.id, list, projectId), data: { isDefault: false } });
    await tx.savedView.update({ where: { id: view.id }, data: { isDefault: on === true } });
  });
  refresh(list, projectId);
}

export async function deleteView(list: SavedViewList, projectId: string | null, viewId: string): Promise<void> {
  const user = await requireList(list, projectId);
  await prisma.savedView.deleteMany({ where: { ...visible(user.id, list, projectId), id: String(viewId) } });
  refresh(list, projectId);
}
