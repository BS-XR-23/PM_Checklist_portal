import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { PresalesDashboardView } from "@/app/presales/dashboard/dashboard-view";
import { portfolioTabsFor } from "@/lib/portfolio-tabs";
import { PortfolioTabs } from "../portfolio-tabs";

export const dynamic = "force-dynamic";

/** The presales dashboard inside the Portfolio, for people who see both. */
export default async function PortfolioPresalesPage(props: { searchParams: Promise<{ period?: string }> }) {
  const { period } = await props.searchParams;
  const user = await requireUser();
  const tabs = portfolioTabsFor(user.role);
  if (!tabs.some((t) => t.label === "Presales")) redirect(tabs.length ? "/portfolio" : "/projects");

  return (
    <AppShell user={user}>
      <header className="flex flex-wrap items-start justify-between gap-3 bg-white px-4 pb-1 pt-4 sm:px-6">
        <div>
          <h1 className="text-2xl font-bold leading-tight text-slate-900">Portfolio</h1>
          <p className="text-sm text-slate-500">What presales may bring in: how deals convert, where the value sits and what&apos;s stuck. Values in USD at the portal rate.</p>
        </div>
        <Link href="/presales" prefetch={false} className="shrink-0 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50">
          Open pipeline →
        </Link>
      </header>
      <PortfolioTabs active="Presales" role={user.role} />
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <PresalesDashboardView period={period} basePath="/portfolio/presales" />
      </main>
    </AppShell>
  );
}
