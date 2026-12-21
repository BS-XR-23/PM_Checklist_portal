import type { Role } from "@prisma/client";
import { canViewPresales } from "@/lib/presales-pipeline";

const PORTFOLIO_ROLES: readonly Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER"];

export const PORTFOLIO_TABS = [
  { href: "/portfolio", label: "Overview" },
  { href: "/portfolio/timeline", label: "Timeline" },
  { href: "/portfolio/presales", label: "Presales" },
] as const;

export type PortfolioTab = (typeof PORTFOLIO_TABS)[number]["label"];

/** The Portfolio tabs this role may open; none for people without the Portfolio. Presales follows its own rule. */
export const portfolioTabsFor = (role: Role) =>
  PORTFOLIO_ROLES.includes(role) ? PORTFOLIO_TABS.filter((t) => t.label !== "Presales" || canViewPresales(role)) : [];
