"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { autofillPmPlanAction } from "./pmplan-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

/** Fills empty plan fields and tables from project data; never overwrites what's written. */
export function AutofillButton({ projectId }: { projectId: string }) {
  const [pending, startTransition] = useActionTransition();
  return (
    <button
      type="button"
      disabled={pending}
      title="Fills only empty fields and tables, from the team, dates, milestones and sprints plus BS23's standard text. Nothing already written is changed."
      onClick={() =>
        void confirmAction("Fill the plan's empty fields and tables from project data and BS23's standard text? Nothing already written is changed.").then(
          (ok) =>
            ok &&
            startTransition(async () => {
              try {
                const r = await autofillPmPlanAction(projectId);
                const total = r.fields + r.stakeholders + r.resources + r.timeline;
                window.alert(
                  total === 0
                    ? "Nothing to fill: every field the auto-fill covers already has content."
                    : `Filled ${r.fields} field(s), linked ${r.stakeholders} stakeholder(s), added ${r.resources} resource row(s) and ${r.timeline} timeline phase(s). Review and edit them like any other text.`
                );
                // Inline editors keep their own copy of the text, so reload to show the filled values.
                window.location.reload();
              } catch (e) {
                window.alert(errorText(e, "Auto-fill failed."));
              }
            })
        )
      }
      className="rounded-md border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-medium text-brand-700 hover:bg-brand-100 disabled:opacity-50 shrink-0"
    >
      {pending ? "Filling…" : "Auto-fill from project data"}
    </button>
  );
}
