"use client";

import { useEffect, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { createProjectAction } from "./actions";
import { PROJECT_TYPES, PROJECT_TYPE_LABELS } from "@/lib/schedule";
import { ClientPicker } from "@/components/ui/client-picker";
import { errorText, isRedirectSignal } from "@/lib/user-error";
import { DIALOG_BACKDROP } from "@/components/ui/dashboard";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";

/**
 * Super-Admin "New Project" — a dialog instead of a form that expanded
 * inline in the page header and pushed the whole list down. What it says it
 * creates is read from the live Checklist Template (checklistSummary), not
 * hard-coded counts that drift when the template is edited.
 */
export function NewProjectDialog({
  pmUsers,
  people,
  roles,
  checklistSummary,
  clientNames,
  offerWorkspace = false,
}: {
  pmUsers: { id: string; name: string }[];
  people: { id: string; name: string; title: string | null }[];
  /** Roles to fill up front (ProjectRole key and name); the rest go on the staffing plan later. */
  roles: { key: string; name: string }[];
  checklistSummary: string;
  /** Existing clients, for the client picker. */
  clientNames: string[];
  /** Microsoft 365 is set up (Phase 4): offer to create the Teams channel and SharePoint folder. */
  offerWorkspace?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useActionTransition();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, pending]);

  return (
    <>
      <button onClick={() => setOpen(true)} className="shrink-0 rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
        + New Project
      </button>

      {open && (
        <div className={DIALOG_BACKDROP} onClick={() => !pending && setOpen(false)}>
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-project-title"
            onClick={(e) => e.stopPropagation()}
            action={(formData) =>
              startTransition(async () => {
                setError(null);
                try {
                  await createProjectAction(formData);
                } catch (err) {
                  // redirect() on success throws a NEXT_REDIRECT that must propagate.
                  if (isRedirectSignal(err)) throw err;
                  setError(errorText(err, "Failed to create the project."));
                }
              })
            }
            className="m-auto max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"
          >
            <div>
              <h2 id="new-project-title" className="text-lg font-bold text-slate-900">
                New project
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Sets up the project&apos;s checklists from the Checklist Template{checklistSummary ? ` (${checklistSummary} items)` : ""} and a PM Plan pre-filled
                with the template defaults. Client milestones and payments are added afterwards on Milestones &amp; Payments. Won a presales deal? Use{" "}
                <span className="font-medium">Mark as won</span> on the deal instead — it creates the project for you.
              </p>
            </div>

            <div>
              <label className={labelClass}>Project name *</label>
              <input name="name" required autoFocus className={inputClass} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className={labelClass}>Client</label>
                <ClientPicker names={clientNames} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Total contract value ($)</label>
                <input name="contractValue" type="number" step="0.01" min="0" className={inputClass} />
              </div>
            </div>
            <div>
              <label className={labelClass}>Project manager</label>
              <select name="pmUserId" defaultValue="" className={inputClass}>
                <option value="">Assign later (Team tab)</option>
                {pmUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              {pmUsers.length === 0 && <p className="mt-1 text-[11px] text-slate-400">No active users with the PM role yet — add one in Admin → Portal accounts.</p>}
            </div>

            <fieldset className="space-y-3 rounded-xl border border-slate-200 p-4">
              <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Schedule and team</legend>
              <p className="text-xs text-slate-500">
                Fill these in and every checklist item gets its planned date and owner straight away (a role left empty hands its items to the
                Project Manager). The project type also adds the roles that type needs to the staffing plan. All optional; dates and type can
                change on Setup, people on Team › Staffing plan.
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelClass}>Start date</label>
                  <input name="startDate" type="date" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>End date</label>
                  <input name="endDate" type="date" className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Project type</label>
                  <select name="projectType" defaultValue="" className={inputClass}>
                    <option value="">Not set</option>
                    {PROJECT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {PROJECT_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {roles.map((role) => (
                  <div key={role.key}>
                    <label className={labelClass}>{role.name}</label>
                    <select name={`key_${role.key}`} defaultValue="" className={inputClass}>
                      <option value="">{role.key === "PM" ? "The PM above (if linked to a person)" : "Not yet"}</option>
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                          {p.title ? ` — ${p.title}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              {people.length === 0 && <p className="text-[11px] text-slate-400">No people yet — add them in Admin → People.</p>}
            </fieldset>

            {offerWorkspace && (
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" name="createWorkspace" value="1" defaultChecked className="mt-0.5" />
                <span>
                  Also create the project&apos;s Teams channel and SharePoint folder
                  <span className="block text-xs text-slate-500">Completes &quot;Create MS Teams channel and SharePoint space&quot; with the link. If it fails, the project is still created; retry from Setup → Integrations.</span>
                </span>
              </label>
            )}

            {error && <p className="text-sm text-risk-600">{error}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={pending}
                className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button type="submit" disabled={pending} className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
                {pending ? "Creating..." : "Create project"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
