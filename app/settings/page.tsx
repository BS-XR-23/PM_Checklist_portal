import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";
import { appBaseUrl, isEmailConfigured } from "@/lib/email";
import { digestDefaultOn } from "@/lib/digest-prefs";
import { SettingsForm } from "./settings-form";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { emailDigest: true, emailAlerts: true, calendarToken: true, person: { select: { id: true } } },
  });

  return (
    <AppShell user={user}>
      <HeaderBar title="Settings" subtitle="Your email and calendar preferences." />
      <main className="max-w-3xl mx-auto p-4 sm:p-6">
        <SettingsForm
          emailConfigured={isEmailConfigured()}
          digest={row.emailDigest}
          digestDefault={digestDefaultOn(user.role, !!row.person)}
          alerts={row.emailAlerts}
          calendarUrl={row.calendarToken ? `${appBaseUrl()}/api/calendar/${row.calendarToken}.ics` : null}
        />
      </main>
    </AppShell>
  );
}
