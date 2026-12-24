"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useActionTransition } from "@/components/ui/action-errors";
import { AUTH_CARD, AUTH_INPUT, AUTH_LABEL, AUTH_SUBMIT } from "@/components/ui/auth-shell";
import { chooseNewPassword } from "./actions";

export function ChangePasswordForm() {
  const router = useRouter();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  return (
    <form
      className={AUTH_CARD}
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
        <label htmlFor="new-password" className={AUTH_LABEL}>
          New password (at least 8 characters)
        </label>
        <input id="new-password" type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={AUTH_INPUT} />
      </div>
      <div>
        <label htmlFor="confirm-password" className={AUTH_LABEL}>
          New password again
        </label>
        <input id="confirm-password" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={AUTH_INPUT} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-risk-600">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className={AUTH_SUBMIT}>
        {pending ? "Saving..." : "Save and continue"}
      </button>
      <button type="button" onClick={() => signOut({ callbackUrl: "/login" })} className="w-full text-center text-xs font-medium text-slate-500 hover:text-slate-800">
        Sign out
      </button>
    </form>
  );
}
