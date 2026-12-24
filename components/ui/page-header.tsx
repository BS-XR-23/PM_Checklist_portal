import clsx from "clsx";
import { PathIcon } from "@/components/ui/dashboard";

/**
 * The title band of a plain (non-dashboard) page such as Settings or People:
 * a small brand icon tile, the title, a line on what the page is for, actions
 * on the right and, below, the page's tabs. The dashboard pages use PageHero
 * on their decorative canvas instead; this is the same header in a white band.
 */
export function PageHeader({
  icon,
  title,
  subtitle,
  actions,
  children,
  className,
}: {
  /** One SVG path (Lucide-style), e.g. from ICONS in components/ui/dashboard. */
  icon: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  /** Tabs under the title. */
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={clsx("border-b border-slate-200 bg-white", className)}>
      <div className={clsx("flex flex-wrap items-center gap-x-4 gap-y-3 px-4 pt-4 sm:px-6", children ? "pb-2" : "pb-4")}>
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-sky-400 text-white shadow-[0_6px_16px_rgba(37,99,235,0.28)]"
        >
          <PathIcon d={icon} size={20} />
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="text-xl font-extrabold leading-tight tracking-tight text-slate-900">{title}</h1>
          {subtitle && <div className="mt-0.5 max-w-3xl text-sm text-slate-500">{subtitle}</div>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2.5 sm:shrink-0">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
