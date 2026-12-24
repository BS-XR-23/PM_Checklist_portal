"use client";

import Link from "next/link";
import { useState } from "react";
import type { PortalLevel } from "@prisma/client";
import type { ReactNode } from "react";
import { initials } from "@/lib/format";
import { needsPersonLink, type Tick } from "@/lib/user-rules";
import { TICK_LABELS } from "@/lib/constants";
import { TICK_PILL } from "@/lib/colors";
import { ResetPasswordButton } from "./reset-password-button";
import { UserActiveToggle } from "./user-active-toggle";
import { UserActionsMenu } from "./user-actions-menu";
import { UserProfileField } from "./user-profile-field";
import { AddToPeopleButton } from "./add-to-people-button";

export type UserRow = {
  id: string;
  name: string;
  email: string;
  level: PortalLevel;
  presalesAccess: boolean;
  viewAllProjects: boolean;
  seesMoney: boolean;
  /** The viewer may set this account's level and ticks (lib/user-rules.ts mayChangeAccount). */
  canChange: boolean;
  isActive: boolean;
  personName: string | null;
  // Only populated for archived (inactive) users, and only when the viewer
  // can edit — answers the question someone lands on the Archived tab to
  // ask ("can this actually be cleaned up?") without opening the menu.
  deletionBlocked?: { auditLogCount: number; presalesProjectCount: number } | null;
};

export type RoleGroupData = {
  key: string;
  label: string;
  description: string;
  icon: ReactNode;
  iconWrapClass: string;
  avatarClass: string;
  users: UserRow[];
};

export function RoleGroupSection({
  group,
  currentUserId,
  canEdit,
  levels,
  givableTicks,
}: {
  group: RoleGroupData;
  currentUserId: string;
  /** Super Admin: names, emails, passwords, People links, deactivate and delete. */
  canEdit: boolean;
  /** The levels the viewer may give. */
  levels: PortalLevel[];
  /** The ticks the viewer may set. */
  givableTicks: Tick[];
}) {
  const [collapsed, setCollapsed] = useState(false);
  if (group.users.length === 0) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="w-full flex items-center gap-3 px-4 py-3.5 text-left hover:bg-slate-50/60"
      >
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${group.iconWrapClass}`}>
          <span className="h-4 w-4 [&>svg]:h-4 [&>svg]:w-4">{group.icon}</span>
        </span>
        <span className="text-sm font-bold text-slate-900 uppercase tracking-wide">{group.label}</span>
        <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
          {group.users.length}
        </span>
        <span className="hidden sm:inline text-xs text-slate-400">{group.description}</span>
        <span className={`ml-auto text-slate-400 text-xs transition-transform ${collapsed ? "-rotate-90" : ""}`}>▾</span>
      </button>
      {!collapsed && (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3 min-w-[200px]">User</th>
                <th className="px-4 py-3 min-w-[200px]">Email</th>
                <th className="px-4 py-3 w-44">In People</th>
                <th className="px-4 py-3 w-32">Password</th>
                <th className="px-4 py-3 w-28">Status</th>
                <th className="px-4 py-3 w-16">Actions</th>
              </tr>
            </thead>
            <tbody>
              {group.users.map((u) => (
                <UserRowView key={u.id} u={u} isSelf={u.id === currentUserId} canEdit={canEdit} levels={levels} givableTicks={givableTicks} avatarClass={group.avatarClass} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function UserRowView({ u, isSelf, canEdit, levels, givableTicks, avatarClass }: { u: UserRow; isSelf: boolean; canEdit: boolean; levels: PortalLevel[]; givableTicks: Tick[]; avatarClass: string }) {
  // Name/email stay plain text until "Edit" — always-live text boxes meant a
  // stray keystroke could change someone's login email.
  const [editing, setEditing] = useState(false);

  return (
    <tr className="border-t border-slate-100">
      <td className="px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${avatarClass}`}>
            {initials(u.name)}
          </span>
          <div className="min-w-0 flex-1 font-medium text-slate-800">
            {editing ? <UserProfileField userId={u.id} field="name" value={u.name} /> : u.name}
          </div>
          {isSelf && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">You</span>}
        </div>
        {u.level !== "SUPER_ADMIN" && u.level !== "GUEST" && (u.presalesAccess || u.viewAllProjects || u.seesMoney) && (
          <div className="mt-1 flex flex-wrap gap-1 pl-9">
            {u.presalesAccess && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${TICK_PILL.presalesAccess}`}>{TICK_LABELS.presalesAccess}</span>}
            {u.viewAllProjects && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${TICK_PILL.viewAllProjects}`}>{TICK_LABELS.viewAllProjects}</span>}
            {u.seesMoney && <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${TICK_PILL.seesMoney}`}>{TICK_LABELS.seesMoney}</span>}
          </div>
        )}
      </td>
      <td className="px-4 py-3.5 text-slate-500">
        {editing ? <UserProfileField userId={u.id} field="email" value={u.email} /> : <span className="break-all">{u.email}</span>}
        {canEdit && (
          <button type="button" onClick={() => setEditing((v) => !v)} className="mt-0.5 block text-[11px] font-medium text-brand-600 hover:underline">
            {editing ? "Done" : "Edit name & email"}
          </button>
        )}
      </td>
      <td className="px-4 py-3.5">
        {u.personName ? (
          <span className="inline-flex items-center rounded-full bg-good-50 px-2 py-0.5 text-xs font-semibold text-good-700" title="Linked to this People record">
            Linked to {u.personName}
          </span>
        ) : (
          <div className="space-y-1">
            {needsPersonLink(u.level) ? (
              <span
                className="inline-flex items-center rounded-full bg-warn-50 px-2 py-0.5 text-xs font-semibold text-warn-700"
                title="Not in People, so they can't hold a project role, own checklist, risk or action items, or be staffed on a project."
              >
                Not in People
              </span>
            ) : (
              <span className="text-slate-400 text-xs" title="Clients and guests only need to be in People if they work on projects.">
                Not in People
              </span>
            )}
            {canEdit && u.isActive && <AddToPeopleButton userId={u.id} />}
          </div>
        )}
      </td>
      <td className="px-4 py-3.5">{canEdit ? <ResetPasswordButton userId={u.id} email={u.email} /> : <span className="text-slate-300">—</span>}</td>
      <td className="px-4 py-3.5">
        <UserActiveToggle isActive={u.isActive} />
        {!u.isActive && u.deletionBlocked && (
          <p className="mt-1 text-[11px] text-slate-400 max-w-[10rem]">
            {u.deletionBlocked.auditLogCount + u.deletionBlocked.presalesProjectCount > 0
              ? "Has history — can't be deleted"
              : "No activity — can be deleted"}
          </p>
        )}
      </td>
      <td className="px-4 py-3.5">
        {canEdit || u.canChange ? (
          <UserActionsMenu
            userId={u.id}
            email={u.email}
            level={u.level}
            ticks={{ presalesAccess: u.presalesAccess, viewAllProjects: u.viewAllProjects, seesMoney: u.seesMoney }}
            levels={levels}
            givableTicks={givableTicks}
            canChange={u.canChange}
            canManage={canEdit}
            isActive={u.isActive}
            isSelf={isSelf}
          />
        ) : (
          <Link href={`/admin/users/${u.id}/access`} className="text-xs font-medium text-brand-600 hover:text-brand-800 hover:underline">
            View access
          </Link>
        )}
      </td>
    </tr>
  );
}
