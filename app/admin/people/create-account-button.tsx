"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import type { PortalLevel } from "@prisma/client";
import { LEVEL_LABELS } from "@/lib/constants";
import { createAccountForPerson } from "../users/user-actions";
import { errorText } from "@/lib/user-error";

// Someone in People works on projects, so the useful starting levels are
// Project user or Guest; the rest are set on Portal accounts afterwards.
const LEVELS: PortalLevel[] = ["PROJECT_USER", "GUEST"];

/** People row: makes a portal account for this person, already linked, and shows the temporary password once (or says it's the default). */
export function CreateAccountButton({ personId, personName, personEmail }: { personId: string; personName: string; personEmail: string | null }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(personEmail ?? "");
  const [level, setLevel] = useState<PortalLevel>("PROJECT_USER");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ email: string; tempPassword: string | null } | null>(null);
  const [pending, startTransition] = useActionTransition();

  if (result) {
    return (
      <p className="mt-1 rounded-md border border-good-200 bg-good-50 px-2 py-1.5 text-[11px] text-good-800">
        {result.tempPassword ? (
          <>
            Account created for {result.email}. Temporary password: <span className="font-mono font-semibold">{result.tempPassword}</span>. Share it
            through a secure channel now; it won&apos;t be shown again.
          </>
        ) : (
          <>Account created for {result.email} with the default password.</>
        )}{" "}
        They choose their own when they first sign in.
      </p>
    );
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="block text-left text-[11px] font-medium text-brand-600 hover:underline">
        Create account
      </button>
    );
  }
  return (
    <form
      className="mt-1 space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          try {
            setResult(await createAccountForPerson(personId, email, level));
          } catch (err) {
            setError(errorText(err, "Couldn't create the account."));
          }
        });
      }}
    >
      <p className="text-[11px] text-slate-500">A portal account for {personName}, linked to this record.</p>
      <input
        type="email"
        required
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        placeholder="Email"
        aria-label="Email"
        className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
      />
      <select value={level} onChange={(e) => setLevel(e.target.value as PortalLevel)} aria-label="Level" className="w-full rounded border border-slate-300 px-2 py-1 text-xs">
        {LEVELS.map((l) => (
          <option key={l} value={l}>
            {LEVEL_LABELS[l]}
          </option>
        ))}
      </select>
      <div className="flex items-center gap-2">
        <button type="submit" disabled={pending} className="rounded-xl bg-brand-600 px-2 py-1 text-[11px] font-medium text-white disabled:opacity-50">
          {pending ? "Creating…" : "Create"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-[11px] text-slate-500 hover:underline">
          Cancel
        </button>
      </div>
      {error && <p className="text-[11px] text-risk-600">{error}</p>}
    </form>
  );
}
