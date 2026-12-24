"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { deleteProject, restoreProject, permanentlyDeleteProject } from "./actions";
import { confirmAction } from "@/components/ui/confirm-dialog";

export function DeleteButton({ projectId }: { projectId: string }) {
  const [pending, startTransition] = useActionTransition();

  return (
    <button
      onClick={async (e) => {
        // The card itself is a <Link> to the project dashboard — this
        // button lives inside it, so clicking it must never navigate.
        e.preventDefault();
        e.stopPropagation();
        if (!(await confirmAction("Delete this project? It can be restored later from the Deleted tab."))) return;
        startTransition(() => deleteProject(projectId));
      }}
      disabled={pending}
      className="text-xs font-medium text-risk-400 hover:text-risk-700 disabled:opacity-50"
    >
      {pending ? "..." : "Delete"}
    </button>
  );
}

export function RestoreButton({ projectId }: { projectId: string }) {
  const [pending, startTransition] = useActionTransition();

  return (
    <button
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        startTransition(() => restoreProject(projectId));
      }}
      disabled={pending}
      className="text-xs font-medium text-slate-400 hover:text-slate-700 disabled:opacity-50"
    >
      {pending ? "..." : "Restore"}
    </button>
  );
}

export function PermanentDeleteButton({ projectId }: { projectId: string }) {
  const [pending, startTransition] = useActionTransition();

  return (
    <button
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!(await confirmAction("Permanently delete this project? This cannot be undone — all checklists, milestones, risks, and budget history are erased."))) return;
        startTransition(() => permanentlyDeleteProject(projectId));
      }}
      disabled={pending}
      className="text-xs font-medium text-risk-500 hover:text-risk-700 disabled:opacity-50"
    >
      {pending ? "..." : "Delete Permanently"}
    </button>
  );
}
