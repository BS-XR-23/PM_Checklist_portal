"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { setEmailDigest, setEmailAlerts, regenerateCalendarToken, revokeCalendarToken } from "./actions";
import { errorText } from "@/lib/user-error";

function Toggle({ checked, disabled, onChange, label }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${checked ? "bg-emerald-600" : "bg-slate-300"}`}
    >
      <span className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  );
}

export function SettingsForm({
  emailConfigured,
  digest,
  digestDefault,
  alerts,
  calendarUrl,
}: {
  emailConfigured: boolean;
  digest: boolean | null;
  digestDefault: boolean;
  alerts: boolean;
  calendarUrl: string | null;
}) {
  const [pending, startTransition] = useActionTransition();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const digestOn = digest ?? digestDefault;

  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(errorText(e, "Couldn't save that."));
      }
    });

  return (
    <div className="space-y-6">
      {!emailConfigured && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Email isn&apos;t set up on this server yet, so nothing is emailed. Alerts still appear under Alerts in the sidebar. Your choices below are saved
          and take effect once email is on.
        </p>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-5">
        <h2 className="text-base font-semibold text-slate-900">Email</h2>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-800">Daily digest</p>
            <p className="text-sm text-slate-500">
              One email each working morning with your overdue items and what&apos;s due in the next 7 days. Nothing is sent on days you have nothing due.
            </p>
            {digest === null ? (
              <p className="mt-1 text-xs text-slate-400">Using the default for your role ({digestDefault ? "on" : "off"}).</p>
            ) : (
              <button type="button" disabled={pending} onClick={() => run(() => setEmailDigest(null))} className="mt-1 text-xs text-slate-500 underline hover:text-slate-700">
                Reset to the default for your role ({digestDefault ? "on" : "off"})
              </button>
            )}
          </div>
          <Toggle label="Daily digest" checked={digestOn} disabled={pending} onChange={(v) => run(() => setEmailDigest(v))} />
        </div>
        <div className="flex items-start justify-between gap-4 border-t border-slate-100 pt-5">
          <div>
            <p className="text-sm font-medium text-slate-800">Alert emails</p>
            <p className="text-sm text-slate-500">
              An email when something needs you straight away: a high risk opens, a client milestone goes overdue, or an urgent dependency passes its date. Alerts
              always show in the portal either way.
            </p>
          </div>
          <Toggle label="Alert emails" checked={alerts} disabled={pending} onChange={(v) => run(() => setEmailAlerts(v))} />
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <h2 className="text-base font-semibold text-slate-900">Calendar feed</h2>
        <p className="text-sm text-slate-500">
          Subscribe to this private link in Outlook (Add calendar → Subscribe from web) and your due dates appear there and update by themselves: open checklist
          items, milestones and action items on projects you manage, and anything assigned to you. Anyone with the link can see those dates, so don&apos;t share
          it; replace it if it leaks.
        </p>
        {calendarUrl ? (
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input readOnly value={calendarUrl} onFocus={(e) => e.currentTarget.select()} className="w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700" />
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(calendarUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="shrink-0 rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
              >
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            <div className="flex gap-4 text-xs">
              <button
                type="button"
                disabled={pending}
                onClick={() => window.confirm("Replace your calendar link? The current link stops working, so you'll need to subscribe again.") && run(regenerateCalendarToken)}
                className="text-slate-500 underline hover:text-slate-700"
              >
                Replace link
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => window.confirm("Turn off your calendar link? Calendars subscribed to it stop updating.") && run(revokeCalendarToken)}
                className="text-red-600 underline hover:text-red-700"
              >
                Turn off
              </button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={pending} onClick={() => run(regenerateCalendarToken)} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50">
            Create my calendar link
          </button>
        )}
      </section>

      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
