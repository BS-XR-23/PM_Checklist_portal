import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { AccessLevel } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { computeModuleAccess, ALL_MODULES } from "@/lib/rbac-core";
import { AppShell } from "@/components/layout/app-shell";
import { avatarColorFromString, tagPillStyle } from "@/lib/colors";
import { initials } from "@/lib/format";
import { ACCESS_ROLE_LABELS, LEVEL_LABELS, TICK_LABELS } from "@/lib/constants";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

const REPORT_MODULES = ALL_MODULES;

const ACCESS_LEVEL_STYLE: Record<AccessLevel, { bg: string; text: string }> = {
  NONE: { bg: "#F1F5F9", text: "#94A3B8" },
  READ_LIMITED: { bg: "#FEF3C7", text: "#92400E" },
  READ_FULL: { bg: "#DBEAFE", text: "#1D4ED8" },
  WRITE: { bg: "#D1FAE5", text: "#047857" },
};

function AccessPill({ level }: { level: AccessLevel }) {
  const style = ACCESS_LEVEL_STYLE[level];
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap"
      style={{ backgroundColor: style.bg, color: style.text }}
    >
      {level.replace("_", " ")}
    </span>
  );
}

export default async function UserAccessPage(props: { params: Promise<{ userId: string }> }) {
  const params = await props.params;
  const currentUser = await requireUser();
  // Super Admin, Admin and PMs can open it; Management gets no access to this admin screen.
  if (!can(currentUser, "users.view")) redirect("/projects");

  const targetUser = await prisma.user.findUnique({
    where: { id: params.userId },
    include: { memberships: { include: { project: true, permissions: true }, orderBy: { createdAt: "asc" } } },
  });
  if (!targetUser) notFound();
  const targetSubject = {
    level: targetUser.level,
    presalesAccess: targetUser.presalesAccess,
    viewAllProjects: targetUser.viewAllProjects,
    seesMoney: targetUser.seesMoney,
    leadsProjects: targetUser.memberships.some((m) => m.accessRole === "PM" && !m.project.deletedAt),
  };

  const levelPill = tagPillStyle(LEVEL_LABELS[targetUser.level]);
  const ticks = targetUser.level === "SUPER_ADMIN" || targetUser.level === "GUEST" ? [] : (["presalesAccess", "viewAllProjects", "seesMoney"] as const).filter((t) => targetUser[t]);
  const noMoney = targetUser.seesMoney ? "" : " Without Sees money, money is hidden: every area is Read limited.";

  // Super Admin, Admin and Management get their access from the level alone —
  // computeProjectAccess/computeModuleAccess never consult membership rows
  // for them, so there's nothing per-project to enumerate.
  const blanketNote: string | null =
    targetUser.level === "SUPER_ADMIN"
      ? "Full write access on every project and every module — the only level that manages settings, deletes for good, and changes Admins' and Super Admins' accounts."
      : targetUser.level === "ADMIN"
        ? "Read-only on every project, for every project — no membership row needed. Changes project data only by escalating risks, issues and action items, and through the audited Override on checklist items. Adds people to projects, sets their project roles and areas, and sets Project user and Guest accounts on Portal accounts." + noMoney
        : targetUser.level === "MANAGEMENT"
          ? "Read-only drill-down into every project, except Decision Log and Action Items (off limits, same as Activity) — no membership row needed. Also read-only on People, but no access to Portal accounts at all." + noMoney
          : null;

  return (
    <AppShell user={currentUser}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4">
        <Link href="/admin/users" className="text-xs text-slate-400 hover:text-slate-600">
          ← Back to Users
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold text-white"
            style={{ backgroundColor: avatarColorFromString(targetUser.name) }}
          >
            {initials(targetUser.name)}
          </span>
          <div>
            <h1 className="text-lg font-bold text-slate-900">{targetUser.name}</h1>
            <p className="text-sm text-slate-500">{targetUser.email}</p>
          </div>
          <span
            className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
            style={{ backgroundColor: levelPill.bg, color: levelPill.text }}
          >
            {LEVEL_LABELS[targetUser.level]}
          </span>
          {ticks.map((t) => (
            <span key={t} className="inline-flex items-center rounded-full bg-violet-50 px-2.5 py-0.5 text-xs font-medium text-violet-700">
              {TICK_LABELS[t]}
            </span>
          ))}
          {!targetUser.isActive && (
            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">
              Inactive
            </span>
          )}
        </div>
      </header>

      <main className="p-4 sm:p-6 space-y-4 max-w-4xl">
        {blanketNote ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-sm font-semibold text-slate-900 mb-1">Effective access</h2>
            <p className="text-sm text-slate-600">{blanketNote}</p>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100">
              <h2 className="text-sm font-semibold text-slate-900">Per-project access</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {targetUser.level === "PROJECT_USER"
                  ? "The projects they're on the staffing plan of (as a Member), plus any they were added to by hand with a project role — exactly what each project's Team tab shows."
                  : "Exactly what's configured on each project's Team tab, read only — nothing until an Admin adds a row."}
                {targetSubject.viewAllProjects &&
                  ` With View all projects they also read every other project${targetSubject.seesMoney ? "" : ", without money"} (Decision Log and Action Items hidden).`}
                {targetSubject.seesMoney && " Sees money turns Read limited into Read full on every project they're on."}
              </p>
            </div>
            {targetUser.memberships.length === 0 ? (
              <p className="text-sm text-slate-400 p-4">Not a member of any project — this user can&apos;t open anything yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {targetUser.memberships.map((m) => (
                  <div key={m.id} className="px-4 py-3">
                    <div className="flex items-center gap-2 mb-2">
                      <Link href={`/projects/${m.projectId}/dashboard`} className="font-medium text-slate-800 hover:underline">
                        {m.project.name}
                      </Link>
                      <span className="text-xs text-slate-400">
                        ({ACCESS_ROLE_LABELS[m.accessRole]} on this project{m.viaStaffing ? ", from the staffing plan" : ""})
                      </span>
                    </div>
                    {m.accessRole === "PM" && targetUser.level === "PROJECT_USER" ? (
                      <p className="text-xs text-slate-500">Full write on all modules.</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-4 gap-y-1.5">
                        {REPORT_MODULES.map((mod) => (
                          <div key={mod} className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-slate-500">{mod.replace(/_/g, " ")}</span>
                            <AccessPill level={computeModuleAccess(targetSubject, { accessRole: m.accessRole, permissions: m.permissions }, mod)} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </AppShell>
  );
}
