import Link from "next/link";
import clsx from "clsx";
import type { Rag } from "@/lib/rag";
import { DecorBackground } from "@/components/ui/decor-background";

// Shared building blocks of the dashboard pages (Clients, My Work, Portfolio;
// Presales and the project Dashboard next). Colors follow the semantic rules
// in tailwind.config.ts: brand, good, warn, risk, slate.

/**
 * The shell of a dashboard page: a pale blue-grey canvas with DecorBackground
 * behind a centered column. Put the content on GLASS_CARDs. Prints plain.
 * overflow-clip (not hidden) clips the glows without breaking `sticky`.
 * A project's tabs don't use it: their layout (app/projects/[projectId]/
 * layout.tsx) already lays the same canvas under every tab.
 */
export function DashboardPage({ children, width = "max-w-7xl", className }: { children: React.ReactNode; width?: string; className?: string }) {
  return (
    <div className={clsx("relative min-h-screen overflow-clip bg-[#F3F6FB] print:min-h-0 print:overflow-visible print:bg-white", className)}>
      <div className="print:hidden">
        <DecorBackground />
      </div>
      <div className={clsx("relative mx-auto space-y-5 p-4 sm:p-6 print:max-w-none print:p-0", width)}>{children}</div>
    </div>
  );
}

/**
 * A page's title row: a brand icon tile, the title and a line on what it's
 * for, then actions. `back` puts a small link above (a detail page's way back
 * to its list); `children` adds lines under the subtitle (tags, meta).
 */
export function PageHero({
  icon,
  title,
  subtitle,
  actions,
  back,
  children,
}: {
  icon: string;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  children?: React.ReactNode;
}) {
  return (
    <header className="space-y-2 pt-1">
      {back && (
        <Link href={back.href} prefetch={false} className={clsx("inline-block rounded text-xs font-semibold text-slate-500 hover:text-brand-700 print:hidden", FOCUS_RING)}>
          ← {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <span
          aria-hidden
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-sky-400 text-white shadow-[0_12px_28px_rgba(37,99,235,0.35)] print:hidden"
        >
          <PathIcon d={icon} size={26} />
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h1 className="break-words text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
          {subtitle && <div className="max-w-2xl text-sm text-slate-600">{subtitle}</div>}
          {children}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2 print:hidden">{actions}</div>}
      </div>
    </header>
  );
}

/** A page's main action (New Project, + New Opportunity): solid brand blue, the same size as LIGHT_BUTTON beside it. */
export const PRIMARY_BUTTON =
  "inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_6px_16px_rgba(37,99,235,0.3)] hover:bg-brand-700 disabled:opacity-60";

/** A secondary button on a dashboard (Export, Refresh, Activity): white, quiet. */
export const LIGHT_BUTTON =
  "inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-white bg-white/85 px-3 py-2 text-xs font-semibold text-slate-700 shadow-[0_4px_12px_rgba(15,23,42,0.06)] backdrop-blur hover:bg-white disabled:opacity-60";

/** A filter chip; the chosen one is solid brand blue. */
export const chipClass = (active: boolean) =>
  clsx(
    "inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors",
    active ? "border-brand-600 bg-brand-600 text-white shadow-[0_4px_12px_rgba(37,99,235,0.3)]" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
  );

/**
 * A keyboard-only focus ring for links and buttons: a mouse click leaves no
 * box behind, a Tab key press shows a brand ring.
 */
export const FOCUS_RING = "focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2";

/**
 * A pop-up dialog's backdrop: a dimmed, softly blurred page. Its panel takes
 * `m-auto w-full max-w-… rounded-2xl bg-white p-6 shadow-xl`: m-auto centers
 * it, yet a panel taller than the screen still scrolls from its top.
 */
export const DIALOG_BACKDROP = "fixed inset-0 z-50 flex overflow-y-auto bg-slate-900/40 p-4 backdrop-blur-sm";

/** The frosted bar that holds a row of view tabs (PillNav, a project's sub-tabs, Reports). */
export const PILL_BAR =
  "inline-flex max-w-full flex-wrap gap-1 rounded-2xl border border-white bg-white/80 p-1 shadow-[0_4px_12px_rgba(15,23,42,0.06)] backdrop-blur print:hidden";

/** One tab in a PILL_BAR; the open one is solid brand blue. */
export const pillItemClass = (active: boolean) =>
  clsx(
    "inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-sm font-semibold transition-colors",
    FOCUS_RING,
    active ? "bg-brand-600 text-white shadow-[0_4px_12px_rgba(37,99,235,0.3)]" : "text-slate-600 hover:bg-white hover:text-slate-900"
  );

/** A count beside a PILL_BAR tab's label. */
export const pillCountClass = (active: boolean) =>
  clsx(
    "inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded-full px-1.5 text-xs font-semibold",
    active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-500"
  );

/** Tabs between the views of one page (My day / All items, Overview / Summary / Timeline). */
export function PillNav({ label, items }: { label: string; items: { href: string; label: string; active: boolean }[] }) {
  return (
    <nav aria-label={label} className={PILL_BAR}>
      {items.map((t) => (
        <Link key={t.href} href={t.href} prefetch={false} aria-current={t.active ? "page" : undefined} className={pillItemClass(t.active)}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** A section card's title row: a tinted icon tile, the title, then an action on the right. */
export function CardHeader({ icon, tone, title, action, className = "mb-3" }: { icon: string; tone: PillTone; title: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={clsx("flex flex-wrap items-center justify-between gap-2", className)}>
      <div className="flex items-center gap-2.5">
        <span className={clsx("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", ICON_TILE[tone])}>
          <PathIcon d={icon} size={16} />
        </span>
        <h2 className="text-base font-bold text-slate-900">{title}</h2>
      </div>
      {action}
    </div>
  );
}

/** Project health in the semantic tones: Critical red, At Risk amber, Healthy green, no data grey. */
export const RAG_TONE: Record<Rag, PillTone> = { RED: "risk", AMBER: "warn", GREEN: "good", NONE: "neutral" };

/** Icon paths (Lucide-style) the dashboards share. */
export const ICONS = {
  check: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3",
  chart: "M3 3v18h18M7 15l4-4 3 3 6-7",
  alert: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  calendar: "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  money: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  layers: "m12 2 10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",
  gauge: "m12 14 4-4M3.34 19a10 10 0 1 1 17.32 0",
  flag: "M4 22V4M4 4h13l-2 4 2 4H4",
  message: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
  key: "M15.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0zM12 11v11M12 15h3M12 19h3",
  idCard: "M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM9 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM5.5 17a3.5 3.5 0 0 1 7 0M15 10h4M15 14h3",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  briefcase: "M4 7h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18",
  building: "M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4",
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  bulb: "M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z",
  activity: "M22 12h-4l-3 9L9 3l-3 9H2",
  plus: "M12 5v14M5 12h14",
  award: "M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.2 13.9 7 22l5-3 5 3-1.2-8.1",
} as const;

/** A frosted card for content on top of DecorBackground. */
export const GLASS_CARD = "rounded-2xl border border-white bg-white/85 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur";

/**
 * A page-level "nothing here" box (no projects, no lessons, nothing matches):
 * a frosted card, centered grey text. Put a bold first line in a
 * <p className="font-medium text-slate-700"> when there's a second line.
 */
export const EMPTY_CARD = "rounded-2xl border border-white bg-white/85 px-4 py-8 text-center text-sm text-slate-500 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur";

/** The same card, opaque: for content with sticky white cells (wide charts and tables). */
export const SOLID_CARD = "rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)]";

/** Grey diagonal stripes: "not yet" (still to bill, not started) in bars and legends. */
export const STRIPES = "bg-[repeating-linear-gradient(45deg,#E2E8F0_0_6px,#CBD5E1_6px_8px)]";

export type PillTone = "brand" | "good" | "warn" | "risk" | "neutral" | "muted";

const PILL: Record<PillTone, { pill: string; dot: string }> = {
  brand: { pill: "bg-brand-50 text-brand-700", dot: "bg-brand-500" },
  good: { pill: "bg-good-50 text-good-700", dot: "bg-good-500" },
  warn: { pill: "bg-warn-50 text-warn-700", dot: "bg-warn-500" },
  risk: { pill: "bg-risk-50 text-risk-700", dot: "bg-risk-500" },
  neutral: { pill: "bg-slate-100 text-slate-600", dot: "bg-slate-400" },
  muted: { pill: "bg-slate-100 text-slate-600", dot: "bg-slate-300" },
};

/** A rounded status pill with a dot, in one of the semantic tones. */
export function TonePill({ tone, children, dot = true, className }: { tone: PillTone; children: React.ReactNode; dot?: boolean; className?: string }) {
  const s = PILL[tone];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", s.pill, className)}>
      {dot && <span className={clsx("h-1.5 w-1.5 rounded-full", s.dot)} aria-hidden />}
      {children}
    </span>
  );
}

/** The dot color of a tone, for legends and mix bars. */
export const toneDot = (tone: PillTone) => PILL[tone].dot;

/** A stroke icon from one SVG path (Lucide-style, 24×24). Decorative. */
export function PathIcon({ d, size = 18, className }: { d: string; size?: number; className?: string }) {
  return (
    <svg aria-hidden width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={d} />
    </svg>
  );
}

const ICON_TILE: Record<PillTone, string> = {
  brand: "bg-brand-50 text-brand-600",
  good: "bg-good-50 text-good-600",
  warn: "bg-warn-50 text-warn-600",
  risk: "bg-risk-50 text-risk-600",
  neutral: "bg-slate-100 text-slate-600",
  muted: "bg-slate-100 text-slate-500",
};

/** A summary card: tinted icon, label, then the figure and any detail as children. */
export function StatCard({ icon, tone, label, children, className }: { icon: string; tone: PillTone; label: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={clsx(GLASS_CARD, "flex min-w-0 flex-col gap-2.5 p-4", className)}>
      <div className="flex items-center gap-2.5">
        <span className={clsx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", ICON_TILE[tone])}>
          <PathIcon d={icon} />
        </span>
        <span className="text-sm font-semibold text-slate-600">{label}</span>
      </div>
      {children}
    </div>
  );
}

/**
 * A horizontal bar split into parts, each a share (0–1) of the whole, with
 * whatever is left drawn as grey stripes. Small non-zero parts keep a 3px
 * sliver so they stay visible. With `rest={false}` the parts fill the bar on
 * their own (a full split). Decorative: say the figures in text too.
 */
export function SegmentBar({ parts, className, rest = true }: { parts: { share: number; className: string }[]; className?: string; rest?: boolean }) {
  return (
    <div className={clsx("flex gap-0.5 overflow-hidden rounded-full", className)} aria-hidden>
      {parts
        .filter((p) => p.share > 0)
        .map((p, i) => (
          <div key={i} className={clsx("min-w-[3px]", p.className)} style={{ width: `${p.share * 100}%` }} />
        ))}
      {rest && <div className={clsx("flex-1", STRIPES)} />}
    </div>
  );
}

/** A legend for SegmentBar and charts: a swatch and a label per entry. */
export function Legend({ items, className }: { items: { label: string; className: string }[]; className?: string }) {
  return (
    <ul className={clsx("flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700", className)}>
      {items.map((l) => (
        <li key={l.label} className="flex items-center gap-1.5">
          <span className={clsx("h-3 w-3 rounded", l.className)} aria-hidden />
          {l.label}
        </li>
      ))}
    </ul>
  );
}
