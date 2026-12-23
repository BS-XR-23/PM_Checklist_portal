import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { canViewPresales } from "@/lib/presales-pipeline";
import { PresalesDashboardView } from "./dashboard-view";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/** The presales dashboard for everyone who sees the pipeline. Management also has it as a Portfolio tab. */
export default async function PresalesDashboardPage(props: { searchParams: Promise<{ period?: string }> }) {
  const { period } = await props.searchParams;
  const user = await requireUser();
  if (!canViewPresales(user)) redirect("/projects");

  return (
    <AppShell user={user}>
      <header className="border-b border-slate-200 bg-white px-4 sm:px-6 py-4">
        <Link href="/presales" className="text-xs text-slate-400 hover:text-slate-600">
          ← Presales pipeline
        </Link>
        <h1 className="text-xl font-bold text-slate-900">Presales dashboard</h1>
        <p className="text-sm text-slate-500">How deals move through the pipeline, where the value sits and what&apos;s stuck. Values in USD at the portal rate.</p>
      </header>
      <main className="p-4 sm:p-6">
        <PresalesDashboardView period={period} basePath="/presales/dashboard" showValues={can(user, "presales.money")} />
      </main>
    </AppShell>
  );
}
