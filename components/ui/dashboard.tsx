import clsx from "clsx";

// Shared building blocks of the dashboard pages (Clients first; My Work,
// Portfolio, Presales and the project Dashboard next). Colors follow the
// semantic rules in tailwind.config.ts: brand, good, warn, risk, slate.

/** A frosted card for content on top of DecorBackground. */
export const GLASS_CARD = "rounded-2xl border border-white bg-white/85 shadow-[0_10px_30px_rgba(15,23,42,0.06)] backdrop-blur";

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
export function StatCard({ icon, tone, label, children, className }: { icon: string; tone: PillTone; label: string; children: React.ReactNode; className?: string }) {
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
 * sliver so they stay visible. Decorative: say the figures in text too.
 */
export function SegmentBar({ parts, className }: { parts: { share: number; className: string }[]; className?: string }) {
  return (
    <div className={clsx("flex gap-0.5 overflow-hidden rounded-full", className)} aria-hidden>
      {parts
        .filter((p) => p.share > 0)
        .map((p, i) => (
          <div key={i} className={clsx("min-w-[3px]", p.className)} style={{ width: `${p.share * 100}%` }} />
        ))}
      <div className={clsx("flex-1", STRIPES)} />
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
