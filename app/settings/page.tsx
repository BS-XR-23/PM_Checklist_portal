import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { appBaseUrl, isEmailConfigured } from "@/lib/email";
import { digestDefaultOn } from "@/lib/digest-prefs";
import { MICROSOFT_ONLY_HASH_PREFIX } from "@/lib/integrations/microsoft-auth-core";
import { SettingsForm } from "./settings-form";
import { PasswordForm } from "./password-form";
import { SettingsSection } from "./settings-section";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await requireUser();
  const row = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { emailDigest: true, emailAlerts: true, calendarToken: true, passwordHash: true, person: { select: { id: true } } },
  });

  return (
    <SettingsSection title="My preferences" description="Your own email, calendar and password." narrow>
      <SettingsForm
        emailConfigured={isEmailConfigured()}
        digest={row.emailDigest}
        digestDefault={digestDefaultOn(user.role, !!row.person)}
        alerts={row.emailAlerts}
        calendarUrl={row.calendarToken ? `${appBaseUrl()}/api/calendar/${row.calendarToken}.ics` : null}
      />
      <PasswordForm hasPassword={!row.passwordHash.startsWith(MICROSOFT_ONLY_HASH_PREFIX)} />
    </SettingsSection>
  );
}
