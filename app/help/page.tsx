import { notFound } from "next/navigation";
import clsx from "clsx";
import { requireUser } from "@/lib/rbac";
import { canReadGuide } from "@/lib/help-core";
import { helpGuide } from "@/lib/help";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";

export const dynamic = "force-dynamic";

/** The whole user guide (docs/USER_GUIDE.md), for BS23 staff. */
export default async function HelpPage() {
  const user = await requireUser();
  if (!canReadGuide(user.role)) notFound();
  const { headings, html } = helpGuide();

  const contents = (
    <ul className="space-y-1 text-sm">
      {headings.map((h) => (
        <li key={h.slug} className={clsx(h.level === 3 && "pl-5")}>
          <a href={`#${h.slug}`} className={clsx("hover:text-indigo-700 hover:underline", h.level === 3 ? "text-xs text-slate-500" : "text-slate-700")}>
            {h.title}
          </a>
        </li>
      ))}
    </ul>
  );

  return (
    <AppShell user={user}>
      <HeaderBar title="User guide" subtitle="How the portal works, who can see and do what, and how its numbers are calculated." />
      <main className="mx-auto max-w-6xl gap-8 p-4 sm:p-6 lg:flex">
        <details className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 lg:hidden">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">Contents</summary>
          <nav aria-label="Contents" className="mt-3">
            {contents}
          </nav>
        </details>
        <nav aria-label="Contents" className="sticky top-4 hidden max-h-[calc(100vh-2rem)] w-64 shrink-0 self-start overflow-y-auto lg:block">
          {contents}
        </nav>
        <article className="guide min-w-0 flex-1 rounded-xl border border-slate-200 bg-white p-4 sm:p-6" dangerouslySetInnerHTML={{ __html: html }} />
      </main>
    </AppShell>
  );
}
