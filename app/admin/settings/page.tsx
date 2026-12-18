import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";
import { formatBDT, formatMoney } from "@/lib/format";
import { DEFAULT_USD_TO_BDT_RATE, USD_TO_BDT_RATE_KEY, getUsdToBdtRate } from "@/lib/app-settings";
import { FxRateForm } from "./fx-rate-form";

export const dynamic = "force-dynamic";

/** Super Admin settings that apply to the whole portal (roadmap P1.3). */
export default async function AdminSettingsPage() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/projects");

  const [rate, row] = await Promise.all([
    getUsdToBdtRate(),
    prisma.appSetting.findUnique({ where: { key: USD_TO_BDT_RATE_KEY }, select: { updatedAt: true, updatedById: true } }),
  ]);
  const changedBy = row?.updatedById ? await prisma.user.findUnique({ where: { id: row.updatedById }, select: { name: true } }) : null;
  const fmt = (d: Date) => d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  return (
    <AppShell user={user}>
      <HeaderBar title="Portal settings" subtitle="Values that apply across the whole portal. Every change is recorded in the Audit Log." />
      <main className="max-w-3xl mx-auto p-4 sm:p-6 space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">Dollar to taka rate</h2>
          <p className="mt-1 text-xs text-slate-500">
            Presales deals can be entered in USD or BDT. The pipeline totals, the &quot;≈&quot; figure on each deal and the contract value of a deal marked Won use this rate. It is a
            fixed rate you set, not a live exchange-rate feed.
          </p>
          <FxRateForm current={rate} />
          <p className="mt-3 text-xs text-slate-500">
            At this rate {formatBDT(1_000_000)} ≈ {formatMoney(Math.round(1_000_000 / rate))}.{" "}
            {row ? (
              <>
                Last changed {fmt(row.updatedAt)}
                {changedBy ? ` by ${changedBy.name}` : ""}.
              </>
            ) : (
              <>This is the built-in default ({DEFAULT_USD_TO_BDT_RATE}); nobody has changed it yet.</>
            )}
          </p>
          <p className="mt-1 text-xs text-slate-500">Projects already created from a Won deal keep the contract value they got at the time; a new rate doesn&apos;t change them.</p>
        </section>
      </main>
    </AppShell>
  );
}
