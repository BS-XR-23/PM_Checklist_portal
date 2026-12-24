import clsx from "clsx";
import { DecorBackground } from "@/components/ui/decor-background";

/**
 * What a page shows while it loads (the route's loading.tsx): the canvas,
 * a title row, a row of figure cards and a big card, gently pulsing. It
 * mirrors DashboardPage + PageHero so nothing jumps when the page arrives.
 *
 * `shell` draws a sidebar-shaped column too, for routes whose page renders
 * its own AppShell (most top-level pages); a project's tabs sit inside the
 * project layout, which already has the sidebar, header and tabs.
 */
export function PageSkeleton({ shell = false }: { shell?: boolean }) {
  const block = "rounded-2xl bg-white/80 motion-safe:animate-pulse";
  const body = (
    <div role="status" aria-label="Loading" className={clsx("relative space-y-5", shell && "p-4 sm:p-6")}>
      {shell && (
        <div className="flex items-center gap-4 pt-1">
          <div className="h-14 w-14 shrink-0 rounded-2xl bg-gradient-to-br from-brand-600/40 to-sky-400/40 motion-safe:animate-pulse" />
          <div className="flex-1 space-y-2">
            <div className="h-7 w-48 rounded-lg bg-white/80 motion-safe:animate-pulse" />
            <div className="h-4 w-80 max-w-full rounded-lg bg-white/70 motion-safe:animate-pulse" />
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={clsx(block, "h-28")} />
        ))}
      </div>
      <div className={clsx(block, "h-72")} />
      <span className="sr-only">Loading…</span>
    </div>
  );

  if (!shell) {
    return body;
  }
  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <div aria-hidden className="hidden w-60 shrink-0 border-r border-slate-200 bg-white md:block">
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-4">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-sky-400 text-xs font-extrabold text-white">XR</span>
          <div className="h-4 w-28 rounded bg-slate-100" />
        </div>
        <div className="space-y-2 p-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-8 rounded-lg bg-slate-50" />
          ))}
        </div>
      </div>
      <div className="relative min-w-0 flex-1 overflow-clip bg-[#F3F6FB]">
        <DecorBackground />
        <div className="relative mx-auto max-w-7xl">{body}</div>
      </div>
    </div>
  );
}
