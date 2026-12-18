// Client page figures (roadmap P2.4): one client's projects and money, from
// the same milestone rules as the Dashboard and Portfolio (lib/milestones.ts),
// so a client's totals are exactly the sum of what each project shows.
import type { Role } from "@prisma/client";
import { contractMoneySplit, summarizeMilestones, type MilestoneLike, type MoneySplit } from "@/lib/milestones";

// The Portfolio's audience: these roles already see every project's contract
// value and payments there, and all of them may see presales deals. A PM,
// Client, Guest or Team member never sees cross-project money.
export const CLIENT_PAGE_ROLES: readonly Role[] = ["ADMIN", "TPM", "PROGRAM_MANAGER"];
export const canViewClientPages = (role: Role) => CLIENT_PAGE_ROLES.includes(role);

export type ProjectMoneyInput = { contractValue: number; milestones: MilestoneLike[] };

/** One project's contract value split into collected, awaiting payment, scheduled and not on a milestone. */
export function projectMoney(p: ProjectMoneyInput, today: Date = new Date()): MoneySplit {
  return contractMoneySplit(p.contractValue, summarizeMilestones(p.milestones, p.contractValue, today));
}

export type ClientMoney = MoneySplit & {
  /** Not invoiced yet: scheduled on milestones plus not on any milestone. */
  notInvoiced: number;
};

export function sumMoney(splits: MoneySplit[]): ClientMoney {
  const t = splits.reduce(
    (s, m) => ({
      contractValue: s.contractValue + m.contractValue,
      collected: s.collected + m.collected,
      awaiting: s.awaiting + m.awaiting,
      scheduled: s.scheduled + m.scheduled,
      unallocated: s.unallocated + m.unallocated,
    }),
    { contractValue: 0, collected: 0, awaiting: 0, scheduled: 0, unallocated: 0 }
  );
  return { ...t, notInvoiced: t.scheduled + t.unallocated };
}

/** Active projects first, then archived; by name within each. */
export function projectOrder(a: { status: string; name: string }, b: { status: string; name: string }): number {
  return (a.status === "ACTIVE" ? 0 : 1) - (b.status === "ACTIVE" ? 0 : 1) || a.name.localeCompare(b.name);
}
