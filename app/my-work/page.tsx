import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { loadAllItems, loadMyDay } from "@/lib/my-day";
import { hasMyWork } from "@/lib/my-work";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, LIGHT_BUTTON, PageHero, PillNav } from "@/components/ui/dashboard";
import { IconClipboardList } from "@/components/layout/icons";
import { DayView } from "./day-view";
import { ReminderFilters } from "./reminder-filters";
import { SnoozedList } from "./quick-actions";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function MyWorkPage(props: { searchParams: Promise<{ view?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await requireUser();
  if (!hasMyWork(user)) redirect("/projects");
  const all = searchParams.view === "all";
  // An Admin (TPM) reads everything but changes nothing here, so they can only snooze.
  const canEdit = can(user, "myWork.act");

  const activityHref = can(user, "settings.manage") ? "/settings/audit-log" : undefined;

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-6xl">
        <PageHero
          icon={ICONS.check}
          title="My Work"
          subtitle={
            all
              ? "Everything overdue or due in the next 7 days on your projects and on open deals, whoever owns it."
              : "Your day: what to do, who's waiting for you, and who to chase."
          }
          actions={
            activityHref && (
              <Link href={activityHref} prefetch={false} className={LIGHT_BUTTON}>
                <IconClipboardList className="h-4 w-4" width={16} height={16} />
                Activity
              </Link>
            )
          }
        />
        <PillNav
          label="View"
          items={[
            { href: "/my-work", label: "My day", active: !all },
            { href: "/my-work?view=all", label: "All items", active: all },
          ]}
        />
        {all ? <AllItems user={user} canEdit={canEdit} /> : <Day user={user} canEdit={canEdit} />}
      </DashboardPage>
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
