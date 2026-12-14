"use client";

import { signOut } from "next-auth/react";
import { IconLogOut } from "@/components/layout/icons";

/** The sidebar's sign-out: an icon button beside the user's name. */
export function SignOutLink() {
  return (
    <button
      type="button"
      onClick={() => signOut({ callbackUrl: "/login" })}
      aria-label="Sign out"
      title="Sign out"
      className="shrink-0 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-800"
    >
      <IconLogOut className="h-4 w-4" width={16} height={16} />
    </button>
  );
}
