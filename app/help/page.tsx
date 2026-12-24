import { notFound } from "next/navigation";
import clsx from "clsx";
import { requireUser } from "@/lib/rbac";
import { canReadGuide } from "@/lib/help-core";
import { helpGuide } from "@/lib/help";
import { AppShell } from "@/components/layout/app-shell";
import { DashboardPage, ICONS, PageHero } from "@/components/ui/dashboard";

export const dynamic = "force-dynamic";

/** The whole user guide (docs/USER_GUIDE.md), for BS23 staff. */
export default async function HelpPage() {
  const user = await requireUser();
  if (!canReadGuide(user)) notFound();
  const { headings, html } = helpGuide();

  const contents = (
    <ul className="space-y-1 text-sm">
      {headings.map((h) => (
        <li key={h.slug} className={clsx(h.level === 3 && "pl-5")}>
          <a href={`#${h.slug}`} className={clsx("hover:text-brand-700 hover:underline", h.level === 3 ? "text-xs text-slate-500" : "text-slate-700")}>
            {h.title}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <AppShell user={user}>
      <DashboardPage width="max-w-6xl">
        <PageHero icon={ICONS.book} title="User guide" subtitle="How the portal works, who can see and do what, and how its numbers are calculated." />
        <div className="gap-8 lg:flex">
          <details className="mb-4 rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] px-4 py-3 lg:hidden">
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Contents</summary>
            <nav aria-label="Contents" className="mt-3">
              {contents}
            </nav>
          </details>
          <nav aria-label="Contents" className="sticky top-4 hidden rounded-2xl bg-white/70 p-4 backdrop-blur max-h-[calc(100vh-2rem)] w-64 shrink-0 self-start overflow-y-auto lg:block">
            {contents}
          </nav>
          <article className="guide min-w-0 flex-1 rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-4 sm:p-6" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </DashboardPage>
    </AppShell>
  );
}
