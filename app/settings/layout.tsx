import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { settingsSectionsFor } from "@/lib/settings-sections";
import { SettingsTabs } from "./settings-tabs";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";

/** One Settings page: a tab for each section the person may open. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const sections = settingsSectionsFor(user);

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-6xl">
        <PageHero
          icon={ICONS.settings}
          title="Settings"
          subtitle={sections.length > 1 ? "Your own preferences, and how the portal is set up for everyone." : "Your email, calendar and password."}
        />
        {sections.length > 1 && <SettingsTabs sections={sections.map(({ href, label }) => ({ href, label }))} />}
        {children}
      </DashboardPage>
    </AppShell>
  );
}
