import Link from "next/link";
import { redirect } from "next/navigation";
import clsx from "clsx";
import { requireUser } from "@/lib/rbac";
import { loadAllItems, loadMyDay } from "@/lib/my-day";
import { hasMyWork } from "@/lib/my-work";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";
import { DayView } from "./day-view";
import { ReminderFilters } from "./reminder-filters";
import { SnoozedList } from "./quick-actions";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function MyWorkPage(props: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!hasMyWork(user.role)) redirect("/projects");
  const all = searchParams.view === "all";
  // An Admin (TPM) reads everything but changes nothing here, so they can only snooze.
  const canEdit = can(user, "myWork.act");

  return (
    <AppShell user={user}>
      <HeaderBar
        title="My Work"
        subtitle={
          all
            ? "Everything overdue or due in the next 7 days on your projects and on open deals, whoever owns it."
            : "Your day: what to do, who's waiting for you, and who to chase."
        }
        activityHref={can(user, "settings.manage") ? "/settings/audit-log" : undefined}
      />
      <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
        <nav aria-label="View" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
          <ViewLink href="/my-work" label="My day" active={!all} />
          <ViewLink href="/my-work?view=all" label="All items" active={all} />
        </nav>
        {all ? <AllItems user={user} canEdit={canEdit} /> : <Day user={user} canEdit={canEdit} />}
      </main>
    </AppShell>
  );
}

type Props = { user: Awaited<ReturnType<typeof requireUser>>; canEdit: boolean };

async function Day({ user, canEdit }: Props) {
  const { snoozed, ...day } = await loadMyDay(user);
  return (
    <>
      <DayView day={day} canEdit={canEdit} />
      <SnoozedList items={snoozed} />
    </>
  );
}

async function AllItems({ user, canEdit }: Props) {
  const { visible, snoozed } = await loadAllItems(user);
  return (
    <>
      <ReminderFilters items={visible} canEdit={canEdit} />
      <SnoozedList items={snoozed} />
    </>
  );
}

function ViewLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  return (
    <Link href={href} prefetch={false} aria-current={active ? "page" : undefined} className={clsx("rounded-md px-3 py-1.5", active ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900")}>
      {label}
    </Link>
  );
}
