import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { settingsSectionsFor } from "@/lib/settings-sections";
import { SettingsTabs } from "./settings-tabs";

/** One Settings page: a tab for each section the person may open. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const sections = settingsSectionsFor(user.role);

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white">
        <h1 className={`px-4 pt-4 text-xl font-bold leading-tight text-slate-900 sm:px-6 ${sections.length > 1 ? "pb-2" : "pb-4"}`}>Settings</h1>
        {sections.length > 1 && <SettingsTabs sections={sections.map(({ href, label }) => ({ href, label }))} />}
      </header>
      {children}
    </AppShell>
  );
}
