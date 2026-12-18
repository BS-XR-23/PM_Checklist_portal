import type { PresalesOutcome, PresalesStage } from "@prisma/client";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";

// The part of a deal the history (PresalesStageChange) tracks.
export type DealState = { stage: PresalesStage; outcome: PresalesOutcome; onHold: boolean };

export type StateChangeRow = {
  fromStage: PresalesStage | null;
  toStage: PresalesStage;
  fromOutcome: PresalesOutcome | null;
  toOutcome: PresalesOutcome;
  fromOnHold: boolean | null;
  toOnHold: boolean;
};

/**
 * The history row for going from `before` to `after`, or null when none of
 * stage, outcome or hold changed. `before` null means the deal was just created.
 */
export function stateChange(before: DealState | null, after: DealState): StateChangeRow | null {
  if (before && before.stage === after.stage && before.outcome === after.outcome && before.onHold === after.onHold) return null;
  return {
    fromStage: before?.stage ?? null,
    toStage: after.stage,
    fromOutcome: before?.outcome ?? null,
    toOutcome: after.outcome,
    fromOnHold: before?.onHold ?? null,
    toOnHold: after.onHold,
  };
}

const stageLabel = (s: PresalesStage) => PRESALES_STAGE_COLORS[s].label;

/** One line for the deal page's history, e.g. "Qualifying → Proposal" or "Marked Won". */
export function describeChange(row: StateChangeRow): string {
  if (row.fromOutcome === null) return `Created in ${stageLabel(row.toStage)}${row.toOnHold ? ", on hold" : ""}`;
  const parts: string[] = [];
  if (row.fromOutcome !== row.toOutcome) {
    parts.push(row.toOutcome === "WON" ? "Marked Won" : row.toOutcome === "LOST" ? "Marked Lost" : "Reopened");
  }
  if (row.fromStage !== row.toStage) parts.push(`${row.fromStage ? stageLabel(row.fromStage) : "?"} → ${stageLabel(row.toStage)}`);
  if (row.fromOnHold !== row.toOnHold) parts.push(row.toOnHold ? "Put on hold" : "Taken off hold");
  return parts.join(" · ");
}
