"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { SignOutLink } from "@/components/ui/sign-out-link";
import { ChangePasswordModal } from "@/components/ui/change-password-modal";
import { IconGrid, IconChart, IconUser, IconUsers, IconIdCard, IconClipboardList, IconLayers, IconBell, IconTarget, IconMenu, IconX, IconSettings, IconClock, IconCheckCircle, IconRefresh, IconBadge, IconBuilding, IconSearch, IconHelp, IconFileText } from "./icons";
import { GlobalSearch, useSearchShortcut } from "./global-search";
import { HelpPanel } from "./help-panel";
import { initials } from "@/lib/format";
import { ROLE_LABELS } from "@/lib/constants";
import { canViewPresales } from "@/lib/presales-pipeline";
import type { Role } from "@prisma/client";
import { canViewClientPages } from "@/lib/client-summary";
import { canViewLessons } from "@/lib/lessons-core";
import { canReadGuide } from "@/lib/help-core";

// alsoActiveUnder: other paths that keep this item highlighted (e.g. the Admin client screens under Clients).
type NavItem = { href: string; label: string; icon: (props: React.SVGProps<SVGSVGElement>) => React.ReactElement; badge?: number; alsoActiveUnder?: string[] };

export function Sidebar({
  user,
  reminderCount = 0,
  alertCount = 0,
  hasLinkedPerson = false,
  oversees = false,
}: {
  user: { name: string; role: Role };
  reminderCount?: number;
  alertCount?: number;
  hasLinkedPerson?: boolean;
  /** Fills the Delivery Manager role on at least one project now. */
  oversees?: boolean;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const shortcut = useSearchShortcut();
  const [helping, setHelping] = useState(false);
  const hasHelp = canReadGuide(user.role);

  // Ctrl+K / ⌘K opens the search from any page, and closes it again.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearching((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Off-canvas drawer below md — collapses automatically on navigation so it
  // never lingers open after a link click, and locks body scroll while open
  // so the page underneath can't be dragged around behind the backdrop.
  useEffect(() => {
    setOpen(false);
    setHelping(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [open]);

  const primaryItems: NavItem[] = [{ href: "/projects", label: "Projects", icon: IconGrid }];
  // Internal pipeline data: the deal team plus leadership (lib/presales-pipeline.ts).
  if (canViewPresales(user.role)) {
    primaryItems.push({ href: "/presales", label: "Presales", icon: IconTarget });
  }
  if (user.role === "ADMIN" || user.role === "TPM" || user.role === "PROGRAM_MANAGER") {
    primaryItems.push({ href: "/portfolio", label: "Portfolio", icon: IconChart });
  }
  // Client pages: same audience as the Portfolio (lib/client-summary.ts). Super
  // Admin reaches the merge/edit screens (/admin/clients) from there.
  if (canViewClientPages(user.role)) {
    primaryItems.push({ href: "/clients", label: "Clients", icon: IconBuilding, alsoActiveUnder: ["/admin/clients"] });
  }
  if (canViewLessons(user.role)) {
    primaryItems.push({ href: "/lessons", label: "Lessons", icon: IconFileText });
  }
  // Item-level reminders — same role scope as lib/notifications.ts
  // (PROGRAM_MANAGER stays aggregate-only, CLIENT/LIMITED never see it).
  if (user.role === "ADMIN" || user.role === "TPM" || user.role === "PM") {
    primaryItems.push({ href: "/my-work", label: "My Work", icon: IconCheckCircle, badge: reminderCount });
  }
  // LIMITED and TEAM_MEMBER always see this (even unlinked, so the page can tell them to
  // ask an Admin) — every other role only once their account actually has
  // something to show, since the page itself has no role restriction.
  // PROGRAM_MANAGER is excluded even when linked — the page itself
  // redirects them away, so showing the link here would just bounce.
  if (oversees) {
    primaryItems.push({ href: "/my-projects", label: "My projects", icon: IconLayers });
  }
  if ((user.role === "LIMITED" || user.role === "TEAM_MEMBER" || hasLinkedPerson) && user.role !== "PROGRAM_MANAGER") {
    primaryItems.push({ href: "/my-engagement", label: "My Engagement", icon: IconUser });
  }

  // ADMIN (Super Admin) sees the full toolset; TPM (Admin) and PM see Users
  // + People read-only; PROGRAM_MANAGER (Management) sees People read-only
  // only, never Users — matches the page-level guards on each route exactly.
  const adminItems: NavItem[] = [];
  if (user.role === "ADMIN" || user.role === "TPM" || user.role === "PM") {
    adminItems.push({ href: "/admin/users", label: "Portal accounts", icon: IconUsers });
  }
  if (user.role === "ADMIN" || user.role === "TPM" || user.role === "PROGRAM_MANAGER" || user.role === "PM") {
    adminItems.push({ href: "/admin/people", label: "People", icon: IconIdCard });
  }
  if (user.role === "ADMIN") {
    adminItems.push(
      { href: "/admin/project-roles", label: "Project roles", icon: IconBadge },
      { href: "/admin/checklist-template", label: "Checklist Template", icon: IconLayers },
      { href: "/admin/audit-log", label: "Audit Log", icon: IconClipboardList },
      { href: "/admin/jobs", label: "Jobs & Email", icon: IconClock },
      { href: "/admin/integrations", label: "Integrations", icon: IconRefresh },
      { href: "/admin/settings", label: "Portal settings", icon: IconSettings }
    );
  }

  return (
    <>
      {/* Outside the <aside>: its transform would trap a fixed dialog inside the sidebar. */}
      {searching && <GlobalSearch role={user.role} onClose={() => setSearching(false)} />}
      {helping && <HelpPanel pathname={pathname} onClose={() => setHelping(false)} />}

      <div className="md:hidden sticky top-0 z-30 flex items-center gap-2.5 border-b border-slate-200 bg-white px-4 py-3">
        <button
          type="button"
          aria-label="Open navigation menu"
          aria-expanded={open}
          onClick={() => setOpen(true)}
          className="p-1 -ml-1 text-slate-600 hover:text-slate-900"
        >
          <IconMenu className="w-5 h-5" width={20} height={20} />
        </button>
        <span className="flex-1 text-sm font-semibold text-slate-900">XR PM Checklist</span>
        <button type="button" aria-label="Search" onClick={() => setSearching(true)} className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
          <IconSearch width={18} height={18} />
        </button>
        {hasHelp && (
          <button type="button" aria-label="Help with this page" aria-expanded={helping} onClick={() => setHelping((v) => !v)} className="shrink-0 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900">
            <IconHelp width={18} height={18} />
          </button>
        )}
        <AlertBell count={alertCount} active={pathname === "/alerts"} />
      </div>

      {open && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/30"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
        />
      )}

      <aside
        className={clsx(
          "fixed inset-y-0 left-0 z-50 w-60 shrink-0 h-screen flex flex-col border-r border-slate-200 bg-white",
          "transform transition-transform duration-300 ease-in-out",
          open ? "translate-x-0" : "-translate-x-full",
          "md:static md:translate-x-0 md:transition-none md:z-auto md:sticky md:top-0"
        )}
      >
        <div className="px-4 py-4 border-b border-slate-100 flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
            XR
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-slate-900 leading-tight truncate">XR PM Checklist</p>
            <p className="text-xs text-slate-400">Portal</p>
          </div>
          <AlertBell count={alertCount} active={pathname === "/alerts"} />
          {/* The mobile top bar's own toggle sits at the same x-position this
              open drawer covers (z-50, full height), so it's unreachable once
              open — this close button lives inside the drawer itself instead. */}
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setOpen(false)}
            className="md:hidden shrink-0 p-1 text-slate-400 hover:text-slate-600"
          >
            <IconX className="w-4.5 h-4.5" width={18} height={18} />
          </button>
        </div>

        <div className="flex gap-1.5 px-3 pt-3">
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setSearching(true);
            }}
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-500 hover:border-slate-300 hover:text-slate-700"
          >
            <IconSearch className="shrink-0" width={15} height={15} />
            <span className="flex-1 text-left">Search</span>
            {shortcut && <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 font-sans text-[11px] text-slate-500 md:inline">{shortcut}</kbd>}
          </button>
          {hasHelp && (
            <button
              type="button"
              aria-label="Help with this page"
              title="Help with this page"
              aria-expanded={helping}
              onClick={() => {
                setOpen(false);
                setHelping((v) => !v);
              }}
              className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-2 text-slate-500 hover:border-slate-300 hover:text-slate-700"
            >
              <IconHelp width={17} height={17} />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-4">
          <NavGroup items={primaryItems} pathname={pathname} />
          {adminItems.length > 0 && (
            <div>
              <p className="px-2 mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                {user.role === "ADMIN" ? "Admin" : "Directory"}
              </p>
              <NavGroup items={adminItems} pathname={pathname} />
            </div>
          )}
        </nav>

        <div className="border-t border-slate-100 px-3 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
              {initials(user.name)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-800 truncate" title={user.name}>
                {user.name}
              </p>
              <p className="text-xs text-slate-400 truncate">{ROLE_LABELS[user.role]}</p>
            </div>
            <SignOutLink />
          </div>
          {/* Two short links on one line: three didn't fit the 240px sidebar and wrapped. */}
          <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2.5 px-1">
            <Link href="/settings" prefetch={false} className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-slate-500 hover:text-slate-800">
              <IconSettings className="h-3.5 w-3.5" width={14} height={14} />
              Settings
            </Link>
            <ChangePasswordModal />
          </div>
        </div>
      </aside>
    </>
  );
}

// Unread alerts (lib/notify.ts) — high risks, overdue milestones and urgent
// dependencies. Shown to every role: an alert is only ever addressed to the
// person who should act on it.
function AlertBell({ count, active }: { count: number; active: boolean }) {
  return (
    <Link
      href="/alerts"
      prefetch={false}
      aria-label={count > 0 ? `Alerts, ${count} unread` : "Alerts"}
      title="Alerts"
      className={clsx(
        "relative shrink-0 rounded-md p-1.5 transition-colors",
        active ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      )}
    >
      <IconBell className="h-4.5 w-4.5" width={18} height={18} />
      {count > 0 && (
        <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}

function NavGroup({ items, pathname }: { items: NavItem[]; pathname: string }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item) => {
        const active = [item.href, ...(item.alsoActiveUnder ?? [])].some((h) => pathname === h || pathname.startsWith(`${h}/`));
        const Icon = item.icon;
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              prefetch={false}
              className={clsx(
                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              )}
            >
              <Icon className="w-4.5 h-4.5 shrink-0" width={18} height={18} />
              <span className="flex-1">{item.label}</span>
              {!!item.badge && (
                <span className="inline-flex items-center justify-center min-w-[1.25rem] h-5 rounded-full bg-red-500 text-white text-[11px] font-semibold px-1">
                  {item.badge}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
