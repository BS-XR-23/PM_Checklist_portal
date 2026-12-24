"use client";

import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { markAlertRead, markAllAlertsRead } from "./actions";

export type AlertRow = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  projectName: string | null;
  createdAt: string; // ISO
  read: boolean;
  emailed: boolean;
};

const TYPE_STYLE: Record<string, { label: string; className: string }> = {
  HIGH_RISK: { label: "High risk", className: "bg-risk-50 text-risk-700" },
  MILESTONE_OVERDUE: { label: "Milestone", className: "bg-warn-50 text-warn-700" },
  DEPENDENCY_OVERDUE: { label: "Dependency", className: "bg-violet-50 text-violet-700" },
  ESCALATED: { label: "Escalated", className: "bg-risk-100 text-risk-800" },
  REPORT_READY: { label: "Report", className: "bg-brand-50 text-brand-700" },
  HEALTH_WARNING: { label: "Early warning", className: "bg-warn-50 text-warn-700" },
};

function when(iso: string): string {
  const d = new Date(iso);
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return d.toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" });
}

export function AlertsList({ alerts }: { alerts: AlertRow[] }) {
  const router = useRouter();
  const [pending, startTransition] = useActionTransition();
  const unread = alerts.filter((a) => !a.read).length;

  if (alerts.length === 0) {
    return (
      <div className="rounded-2xl border border-white bg-white/85 px-4 py-8 text-center text-sm text-slate-500 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur">
        <p className="text-sm font-medium text-slate-700">No alerts yet</p>
        <p className="mt-1 text-sm text-slate-500">You&apos;ll be told here when a high risk opens, a milestone goes overdue, or an urgent dependency is late.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{unread === 0 ? "All caught up." : `${unread} unread`}</p>
        {unread > 0 && (
          <button
            type="button"
            disabled={pending}
            onClick={() => startTransition(() => markAllAlertsRead())}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            Mark all read
          </button>
        )}
      </div>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {alerts.map((a) => {
          const style = TYPE_STYLE[a.type] ?? { label: "Alert", className: "bg-slate-100 text-slate-600" };
          return (
            <li key={a.id} className={clsx("flex gap-3 px-4 py-3", !a.read && "bg-brand-50/40")}>
              <span className={clsx("mt-1.5 h-2 w-2 shrink-0 rounded-full", a.read ? "bg-transparent" : "bg-brand-500")} aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={clsx("rounded-full px-2 py-0.5 text-[11px] font-medium", style.className)}>{style.label}</span>
                  {a.projectName && <span className="text-xs text-slate-500">{a.projectName}</span>}
                  <span className="text-xs text-slate-400">· {when(a.createdAt)}</span>
                  {a.emailed && <span className="text-xs text-slate-400">· emailed</span>}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    startTransition(async () => {
                      if (!a.read) await markAlertRead(a.id);
                      if (a.href) router.push(a.href);
                    })
                  }
                  className="mt-1 block text-left text-sm font-medium text-slate-900 hover:underline"
                >
                  {a.title}
                </button>
                {a.body && <p className="mt-0.5 text-sm text-slate-600">{a.body}</p>}
              </div>
              {!a.read && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => startTransition(() => markAlertRead(a.id))}
                  className="self-start text-xs text-slate-400 hover:text-slate-700"
                  title="Mark read"
                >
                  Mark read
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
