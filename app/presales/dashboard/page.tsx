import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { canViewPresales } from "@/lib/presales-pipeline";
import { PresalesDashboardView } from "./dashboard-view";
import { DashboardPage, ICONS, LIGHT_BUTTON, PageHero } from "@/components/ui/dashboard";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

/** The presales dashboard for everyone who sees the pipeline. Management also has it as a Portfolio tab. */
export default async function PresalesDashboardPage(props: { searchParams: Promise<{ period?: string }> }) {
  const { period } = await props.searchParams;
  const user = await requireUser();
  if (!canViewPresales(user)) redirect("/projects");

  return (
    <AppShell user={user}>
      <DashboardPage>
        <PageHero
          icon={ICONS.target}
          title="Presales dashboard"
          subtitle="How deals move through the pipeline, where the value sits and what's stuck. Values in USD at the portal rate."
          actions={
            <Link href="/presales" prefetch={false} className={LIGHT_BUTTON}>
              ← Presales pipeline
            </Link>
          }
        />
        <PresalesDashboardView period={period} basePath="/presales/dashboard" showValues={can(user, "presales.money")} />
      </DashboardPage>
    </AppShell>
  );
}
