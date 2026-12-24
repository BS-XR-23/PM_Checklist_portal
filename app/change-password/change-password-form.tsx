"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useActionTransition } from "@/components/ui/action-errors";
import { chooseNewPassword } from "./actions";

const INPUT = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-400";

export function ChangePasswordForm() {
  const router = useRouter();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  return (
    <form
      className="bg-white border border-slate-200 rounded-lg shadow-sm p-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        startTransition(async () => {
          setError(null);
          const result = await chooseNewPassword(next, confirm);
          if (!result.ok) {
            setError(result.message);
            return;
          }
          router.push("/");
          router.refresh();
        });
      }}
    >
      <div>
        <label htmlFor="new-password" className="block text-sm font-medium text-slate-700 mb-1">
          New password (at least 8 characters)
        </label>
        <input id="new-password" type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={INPUT} />
      </div>
      <div>
        <label htmlFor="confirm-password" className="block text-sm font-medium text-slate-700 mb-1">
          New password again
        </label>
        <input id="confirm-password" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={INPUT} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-risk-600">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="w-full rounded-md bg-slate-900 text-white text-sm font-medium py-2 hover:bg-slate-800 disabled:opacity-50">
        {pending ? "Saving..." : "Save and continue"}
      </button>
      <button type="button" onClick={() => signOut({ callbackUrl: "/login" })} className="w-full text-center text-xs text-slate-500 hover:text-slate-800">
        Sign out
      </button>
    </form>
  );
}
