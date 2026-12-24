"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { changePassword } from "@/app/admin/users/user-actions";

const FIELDS = [
  { name: "current", label: "Current password", autoComplete: "current-password" },
  { name: "next", label: "New password (at least 8 characters)", autoComplete: "new-password" },
  { name: "confirm", label: "New password again", autoComplete: "new-password" },
] as const;

const EMPTY = { current: "", next: "", confirm: "" };

export function PasswordForm({ hasPassword }: { hasPassword: boolean }) {
  const [values, setValues] = useState(EMPTY);
  const [pending, startTransition] = useActionTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-5 space-y-3">
      <h2 className="text-base font-semibold text-slate-900">Password</h2>
      {!hasPassword ? (
        <p className="text-sm text-slate-500">You sign in with Microsoft, so you have no portal password. Your Microsoft password is changed in your Microsoft account.</p>
      ) : (
        <form
          className="max-w-sm space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (values.next !== values.confirm) {
              setResult({ ok: false, message: "The two new passwords don't match." });
              return;
            }
            setResult(null);
            startTransition(async () => {
              try {
                const r = await changePassword(values.current, values.next);
                setResult(r);
                if (r.ok) setValues(EMPTY);
              } catch {
                setResult({ ok: false, message: "Couldn't change the password. Try again." });
              }
            });
          }}
        >
          {FIELDS.map((f) => (
            <label key={f.name} className="block text-xs font-medium text-slate-600">
              {f.label}
              <input
                type="password"
                name={f.name}
                autoComplete={f.autoComplete}
                value={values[f.name]}
                onChange={(e) => {
                  setValues((v) => ({ ...v, [f.name]: e.target.value }));
                  setResult(null);
                }}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900"
              />
            </label>
          ))}
          <button type="submit" disabled={pending || !values.current || !values.next || !values.confirm} className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
            {pending ? "Saving…" : "Change password"}
          </button>
          {result && (
            <p role="status" className={`text-sm ${result.ok ? "text-good-700" : "text-risk-600"}`}>
              {result.message}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
