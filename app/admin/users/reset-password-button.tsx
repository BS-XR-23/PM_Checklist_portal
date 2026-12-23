"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { resetUserPassword } from "./user-actions";
import { errorText } from "@/lib/user-error";

export function ResetPasswordButton({ userId, email }: { userId: string; email: string }) {
  // null: not reset yet; "": reset to the server's default (never sent here); else the temporary password.
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  if (tempPassword !== null) {
    return (
      <div className="text-xs">
        {tempPassword ? (
          <span className="font-mono font-semibold text-green-800 bg-green-50 border border-green-200 rounded px-1.5 py-0.5">{tempPassword}</span>
        ) : (
          <span className="font-medium text-green-800">Reset to the default password.</span>
        )}{" "}
        <span className="text-slate-500">They choose a new one when they sign in.</span>{" "}
        <button onClick={() => setTempPassword(null)} className="text-slate-400 hover:text-slate-700">
          dismiss
        </button>
      </div>
    );
  }

  return (
    <div>
      <button
        onClick={() => {
          if (!window.confirm(`Reset the password for ${email}? Their current password stops working right away. They sign in with the default reset password (or a temporary one shown here, if the server has no default) and must then choose their own.`)) return;
          startTransition(async () => {
            setError(null);
            try {
              const { tempPassword } = await resetUserPassword(userId);
              setTempPassword(tempPassword ?? "");
            } catch (err) {
              setError(errorText(err, "Failed to reset password."));
            }
          });
        }}
        disabled={pending}
        className="text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline disabled:opacity-50"
      >
        {pending ? "Resetting..." : "Reset password"}
      </button>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
