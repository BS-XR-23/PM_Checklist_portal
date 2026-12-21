import "server-only";
import { prisma } from "@/lib/prisma";
import { readViewState, type SavedViewItem, type SavedViewList } from "@/lib/saved-views-core";

/** This person's views for a list, by name: the ones for everywhere plus, on a project, that project's own. */
export async function loadSavedViews<L extends SavedViewList>(userId: string, list: L, projectId: string | null = null): Promise<SavedViewItem<L>[]> {
  const rows = await prisma.savedView.findMany({
    where: { userId, list, OR: [{ projectId: null }, ...(projectId ? [{ projectId }] : [])] },
    select: { id: true, name: true, state: true, isDefault: true, projectId: true },
  });
  return rows.map((v) => ({ ...v, state: readViewState(list, v.state) })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
