import clsx from "clsx";
import { formatMoney, formatPct } from "@/lib/format";
import type { MoneySplit } from "@/lib/milestones";
import { STRIPES, SegmentBar } from "@/components/ui/dashboard";

/**
 * The contract split four ways (lib/milestones.ts contractMoneySplit), shared by
 * the Dashboard, Milestones & Payments and a client's page. The same money
 * colors as the Clients list: collected green, invoiced amber, still to bill
 * grey stripes, not on any milestone plain grey.
 */
export function MoneyBar({ money }: { money: MoneySplit }) {
  const segments = [
    { label: "Collected", amount: money.collected, swatch: "bg-good-500" },
    { label: "Invoiced, awaiting payment", amount: money.awaiting, swatch: "bg-warn-500" },
    { label: "On milestones, not invoiced", amount: money.scheduled, swatch: STRIPES },
    { label: "Not on any milestone", amount: money.unallocated, swatch: "bg-slate-300" },
  ];
  const share = (n: number) => (money.contractValue > 0 ? n / money.contractValue : 0);
  return (
    <>
      <SegmentBar rest={false} className="h-3.5 bg-slate-100" parts={segments.map((sg) => ({ share: share(sg.amount), className: sg.swatch }))} />
      <ul className="grid grid-cols-1 gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
        {segments.map((sg) => (
          <li key={sg.label} className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-slate-600">
              <span className={clsx("h-3 w-3 rounded", sg.swatch)} aria-hidden />
              {sg.label}
            </span>
            <span className="font-semibold text-slate-800">
              {formatMoney(sg.amount)} <span className="font-normal text-slate-400">{formatPct(share(sg.amount))}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
