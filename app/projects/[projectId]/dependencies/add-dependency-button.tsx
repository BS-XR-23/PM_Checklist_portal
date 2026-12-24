"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { createDependency } from "./dependency-actions";

export function AddDependencyButton({ projectId }: { projectId: string }) {
  const [pending, startTransition] = useActionTransition();

  return (
    <button
      onClick={() => startTransition(() => createDependency(projectId))}
      disabled={pending}
      className="rounded-md bg-brand-600 text-white text-sm font-medium px-4 py-2 hover:bg-brand-700 disabled:opacity-50 shrink-0"
    >
      + Add Dependency
    </button>
  );
}
