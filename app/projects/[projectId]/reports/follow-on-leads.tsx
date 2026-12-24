import Link from "next/link";
import type { PresalesOutcome, PresalesStage } from "@prisma/client";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";

export type FollowOnLead = { id: string; name: string; stage: PresalesStage; outcome: PresalesOutcome; crCode: string | null };

const state = (d: FollowOnLead) => (d.outcome === "OPEN" ? PRESALES_STAGE_COLORS[d.stage].label : d.outcome === "WON" ? "Won" : "Lost");

/**
 * Under the closing report (roadmap P2.5): presales leads started from this
 * project or its change requests, and "Create follow-on presales lead" for
 * Super Admin and the project's PM.
 */
export function FollowOnLeads({ projectId, leads, canStartLead }: { projectId: string; leads: FollowOnLead[]; canStartLead: boolean }) {
  if (!canStartLead && leads.length === 0) return null;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">Follow-on work</h3>
          <p className="text-xs text-slate-500">More work for this client? Start a presales lead: it takes the client, practice area, PM as owner and the closing summary from here, and links back to this project.</p>
        </div>
        {canStartLead && (
          <Link
            href={`/presales/new?fromProject=${projectId}`}
            prefetch={false}
            className="shrink-0 rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 bg-white"
          >
            + Create follow-on presales lead
          </Link>
        )}
      </div>
      {leads.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {leads.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-1.5">
              <Link href={`/presales/${d.id}`} prefetch={false} className="truncate font-medium text-brand-600 hover:underline">
                {d.name}
              </Link>
              <span className="shrink-0 text-xs text-slate-500">
                {d.crCode ? `from ${d.crCode} · ` : ""}
                {state(d)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
