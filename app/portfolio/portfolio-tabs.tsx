import Link from "next/link";
import clsx from "clsx";
import type { Role } from "@prisma/client";
import { portfolioTabsFor, type PortfolioTab } from "@/lib/portfolio-tabs";

export function PortfolioTabs({ active, role }: { active: PortfolioTab; role: Role }) {
  return (
    <nav aria-label="Portfolio" className="flex gap-1 border-b border-slate-200 bg-white px-4 sm:px-6">
      {portfolioTabsFor(role).map((t) => (
        <Link
          key={t.href}
          href={t.href}
          prefetch={false}
          aria-current={t.label === active ? "page" : undefined}
          className={clsx("border-b-2 px-3 py-2.5 text-sm font-medium", t.label === active ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800")}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
