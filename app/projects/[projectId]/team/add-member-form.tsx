"use client";

import { useMemo, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import type { Role } from "@prisma/client";
import { IconUserPlus } from "@/components/layout/icons";
import { ROLE_LABELS } from "@/lib/constants";
import { membershipRoleAllowed } from "@/lib/user-rules";
import { addProjectMember } from "./team-actions";
import { errorText } from "@/lib/user-error";

const ASSIGNABLE_ROLES: Role[] = ["PM", "TEAM_MEMBER", "CLIENT", "LIMITED"];

export type AddableAccount = { id: string; name: string; email: string; role: Role };

/** The project roles an account may hold here, highest first (never above its global role). */
function allowedRoles(account: AddableAccount | undefined): Role[] {
  return account ? ASSIGNABLE_ROLES.filter((r) => membershipRoleAllowed(account.role, r)) : ASSIGNABLE_ROLES;
}

export function AddMemberForm({ projectId, accounts }: { projectId: string; accounts: AddableAccount[] }) {
  const [query, setQuery] = useState("");
  const [userId, setUserId] = useState("");
  const [role, setRole] = useState<Role>("PM");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();

  const selected = accounts.find((a) => a.id === userId);
  const roles = allowedRoles(selected);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = q ? accounts.filter((a) => a.name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)) : accounts;
    // Keep the current pick visible even when the search no longer matches it.
    return selected && !matches.includes(selected) ? [selected, ...matches] : matches;
  }, [accounts, query, selected]);

  const pick = (id: string) => {
    setUserId(id);
    const next = allowedRoles(accounts.find((a) => a.id === id));
    if (!next.includes(role)) setRole(next[0]);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-50 text-violet-600">
          <IconUserPlus className="h-4 w-4" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Give a portal account access</h2>
          <p className="text-xs text-slate-500">Pick an existing portal account and the role it has on this project.</p>
        </div>
      </div>
      {accounts.length === 0 ? (
        <p className="text-sm text-slate-500">
          Every PM, Client and Guest account already has access to this project. To add someone new, create their portal account first
          (Admin › Portal accounts).
        </p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!userId) return;
            setError(null);
            startTransition(async () => {
              try {
                await addProjectMember(projectId, userId, role);
                setUserId("");
                setQuery("");
              } catch (err) {
                setError(errorText(err, "Failed to add member."));
              }
            });
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <div className="flex-1 min-w-[260px] space-y-1.5">
            <label htmlFor="add-member-account" className="block text-xs font-medium text-slate-600">
              Portal account
            </label>
            {accounts.length > 8 && (
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name or email"
                aria-label="Search portal accounts"
                className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-sm placeholder:text-slate-400"
              />
            )}
            <select
              id="add-member-account"
              required
              value={userId}
              onChange={(e) => pick(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">{shown.length ? "Choose an account" : "No account matches"}</option>
              {shown.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} — {a.email} ({ROLE_LABELS[a.role]})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Role on this project</label>
            <select value={role} onChange={(e) => setRole(e.target.value as Role)} className="rounded-md border border-slate-300 px-3 py-2 text-sm">
              {roles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={pending || !userId}
            className="rounded-md bg-slate-900 text-white text-sm font-medium px-4 py-2 hover:bg-slate-800 disabled:opacity-50"
          >
            {pending ? "Adding..." : "Give access"}
          </button>
        </form>
      )}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <p className="text-xs text-slate-400">
        Only existing PM, Client and Guest accounts are listed; someone new gets a portal account first (Admin › Portal accounts). A Client
        starts locked down; a Guest starts at Read Limited across the board. Both are adjustable below.
      </p>
    </div>
  );
}
