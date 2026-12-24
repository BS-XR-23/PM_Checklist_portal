import clsx from "clsx";
import { GLASS_CARD } from "@/components/ui/dashboard";

/**
 * A figure card for the work pages (Milestones, Risks, Delivery, …): the same
 * look as the dashboards' StatCard — a frosted card, a tinted icon tile and
 * the label on one row, the figure large underneath. Status shows through the
 * icon tile's tone (risk/warn when something needs action) and, where it
 * matters, `valueColor` on the figure.
 */
export function StatTile({
  icon,
  iconWrapClass,
  label,
  value,
  subtitle,
  valueColor,
  nowrap,
  bgClass,
}: {
  icon: React.ReactNode;
  /** The icon tile's tint, in the semantic tones, e.g. "bg-good-50 text-good-600". */
  iconWrapClass: string;
  label: React.ReactNode;
  value: string;
  subtitle?: React.ReactNode;
  valueColor?: string;
  // Keep the label on one line (ellipsis instead of wrapping) — for a row of
  // tiles with short, similar-length labels, one card wrapping to two lines
  // while its neighbors don't throws the whole row's alignment off. Opt-in
  // since a few longer labels (e.g. "Invoiced (Awaiting Payment)") rely on
  // wrapping instead of being truncated.
  nowrap?: boolean;
  /** Optional card background override (e.g. "bg-brand-50/60"). */
  bgClass?: string;
}) {
  return (
    <div className={clsx(GLASS_CARD, "flex h-full min-w-0 flex-col gap-2 p-4", bgClass)}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className={clsx("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", iconWrapClass)}>
          <span className="h-4 w-4 [&>svg]:h-4 [&>svg]:w-4">{icon}</span>
        </span>
        <p className={clsx("min-w-0 text-sm font-semibold leading-tight text-slate-600", nowrap && "truncate")}>{label}</p>
      </div>
      <p className={clsx("text-2xl font-extrabold leading-tight tracking-tight text-slate-900", nowrap && "truncate")} style={{ color: valueColor }}>
        {value}
      </p>
      {subtitle != null && <div className="-mt-1 text-xs leading-tight text-slate-500">{subtitle}</div>}
    </div>
  );
}
