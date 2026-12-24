import type { AccessSubject } from "@/lib/access-core";
import { portfolioTabsFor, type PortfolioTab } from "@/lib/portfolio-tabs";
import { PillNav } from "@/components/ui/dashboard";

export function PortfolioTabs({ active, viewer }: { active: PortfolioTab; viewer: AccessSubject }) {
  return <PillNav label="Portfolio" items={portfolioTabsFor(viewer).map((t) => ({ href: t.href, label: t.label, active: t.label === active }))} />;
}
