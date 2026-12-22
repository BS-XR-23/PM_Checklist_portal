import type { Role } from "@prisma/client";

const PORTFOLIO_ROLES: readonly Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER"];

export const PORTFOLIO_TABS = [
  { href: "/portfolio", label: "Overview" },
  { href: "/portfolio/timeline", label: "Timeline" },
  { href: "/portfolio/summary", label: "Summary" },
] as const;

export type PortfolioTab = (typeof PORTFOLIO_TABS)[number]["label"];

/** The Portfolio tabs this role may open; none for people without the Portfolio. */
export const portfolioTabsFor = (role: Role) => (PORTFOLIO_ROLES.includes(role) ? [...PORTFOLIO_TABS] : []);
