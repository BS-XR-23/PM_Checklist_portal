"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import clsx from "clsx";
import type { PortalLevel } from "@prisma/client";
import type { Tick } from "@/lib/user-rules";
import { IconSearch } from "@/components/layout/icons";
import { CreateUserForm } from "./create-user-form";
import { ImportUsersButton } from "./import-users-button";
import { RoleGroupSection, type RoleGroupData } from "./users-directory";

function matchesSearch(name: string, email: string, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return name.toLowerCase().includes(s) || email.toLowerCase().includes(s);
}

type Tab = "ACTIVE" | "ARCHIVED";

function TabButton({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors whitespace-nowrap",
        active ? "bg-brand-600 text-white border-brand-600" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"
      )}
    >
      {label}
      <span
        className={clsx(
          "inline-flex items-center justify-center rounded-full px-1.5 min-w-[1.1rem] text-[10px] font-semibold",
          active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
        )}
      >
        {count}
      </span>
    </button>
  );
}

// Search lives in the page header (next to the title), so its state has to
// sit above both the header row and the directory list below it — the two
// are siblings in the layout, not parent/child.
export function UsersPageClient({
  groups,
  currentUserId,
  sidebar,
  canEdit,
  levels,
  givableTicks,
}: {
  groups: RoleGroupData[];
  currentUserId: string;
  sidebar: ReactNode;
  canEdit: boolean;
  /** The levels the viewer may give; empty when they can't create accounts. */
  levels: PortalLevel[];
  /** The ticks the viewer may set on others. */
  givableTicks: Tick[];
}) {
  const canCreate = levels.length > 0;
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<Tab>("ACTIVE");

  const activeCount = groups.reduce((n, g) => n + g.users.filter((u) => u.isActive).length, 0);
  const archivedCount = groups.reduce((n, g) => n + g.users.filter((u) => !u.isActive).length, 0);

  const tabGroups = groups.map((g) => ({
    ...g,
    users: g.users.filter((u) => (tab === "ACTIVE" ? u.isActive : !u.isActive)),
  }));
  const filteredGroups = tabGroups.map((g) => ({
    ...g,
    users: g.users.filter((u) => matchesSearch(u.name, u.email, search)),
  }));
  const anyResults = filteredGroups.some((g) => g.users.length > 0);

  return (
    <>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Portal accounts</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Who can sign in and what they can see. Someone who works on projects also needs to be in People; clients, guests and most
            management don&apos;t.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search accounts…"
              className="w-72 rounded-lg border border-slate-300 pl-8 pr-3.5 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400"
            />
          </div>
          {canCreate && <ImportUsersButton />}
        </div>
      </header>
      <main className="p-4 sm:p-6">
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_280px] gap-6 items-start">
          <div className="space-y-4 min-w-0">
            {canCreate && <CreateUserForm levels={levels} />}
            <div className="flex items-center gap-2">
              <TabButton label="Active" count={activeCount} active={tab === "ACTIVE"} onClick={() => setTab("ACTIVE")} />
              <TabButton label="Archived" count={archivedCount} active={tab === "ARCHIVED"} onClick={() => setTab("ARCHIVED")} />
            </div>
            <div className="space-y-4">
              {!anyResults && (
                <p className="text-sm text-slate-400 rounded-xl border border-slate-200 bg-white p-4">
                  {search
                    ? `No accounts match "${search}".`
                    : tab === "ARCHIVED"
                      ? "No archived accounts — every account here is active."
                      : "No active accounts."}
                </p>
              )}
              {filteredGroups.map((g) => (
                <RoleGroupSection key={g.key} group={g} currentUserId={currentUserId} canEdit={canEdit} levels={levels} givableTicks={givableTicks} />
              ))}
            </div>
          </div>

          <div className="space-y-4">{sidebar}</div>
        </div>

        {canCreate && (
          <p className="text-xs text-slate-400 mt-4">
            Giving an account access to a project happens on that project&apos;s Team › Portal access tab, with a project role (PM, Tech Lead,
            Member or Viewer). A Guest can only be a Viewer, and moving someone to Guest makes them a Viewer on every project.
          </p>
        )}
      </main>
    </>
  );
}
