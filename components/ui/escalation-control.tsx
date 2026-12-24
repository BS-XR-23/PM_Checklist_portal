"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { setEscalation, type EscalationKind } from "@/app/projects/[projectId]/escalation-actions";
import { confirmAction } from "@/components/ui/confirm-dialog";

export type EscalationInfo = { at: string; by: string | null; note: string | null } | null;

/** "Escalated" pill, plus Escalate / De-escalate for the PM, TPM and Super Admin. */
export function EscalationControl({ kind, id, escalation, canEscalate }: { kind: EscalationKind; id: string; escalation: EscalationInfo; canEscalate: boolean }) {
  const [pending, startTransition] = useActionTransition();
  const when = escalation ? new Date(escalation.at).toLocaleDateString("en-US", { day: "numeric", month: "short" }) : "";

  return (
    <span className="inline-flex items-center gap-1.5">
      {escalation && (
        <span
          className="inline-flex items-center rounded-full bg-risk-100 px-2 py-0.5 text-[11px] font-semibold text-risk-700"
          title={`Escalated ${when}${escalation.by ? ` by ${escalation.by}` : ""}${escalation.note ? `: ${escalation.note}` : ""}`}
        >
          Escalated
        </span>
      )}
      {canEscalate && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (escalation) {
              void confirmAction("De-escalate this item?").then((ok) => ok && startTransition(() => setEscalation(kind, id, false)));
              return;
            }
            const note = window.prompt("Escalate: what needs attention? (optional)");
            if (note === null) return;
            startTransition(() => setEscalation(kind, id, true, note));
          }}
          className="text-[11px] font-medium text-risk-600 hover:text-risk-700 disabled:opacity-50"
        >
          {escalation ? "De-escalate" : "Escalate"}
        </button>
      )}
    </span>
  );
}
