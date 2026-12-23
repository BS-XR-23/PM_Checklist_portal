import { can, type AccessSubject } from "@/lib/access-core";

export const PORTFOLIO_TABS = [
  { href: "/portfolio", label: "Overview" },
  { href: "/portfolio/timeline", label: "Timeline" },
  { href: "/portfolio/summary", label: "Summary" },
] as const;

export type PortfolioTab = (typeof PORTFOLIO_TABS)[number]["label"];

/** The Portfolio tabs this role may open; none for people without the Portfolio. */
export const portfolioTabsFor = (who: AccessSubject) => (can(who, "portfolio.view") ? [...PORTFOLIO_TABS] : []);
