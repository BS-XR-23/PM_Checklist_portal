import { describe, expect, it } from "vitest";
import { describeChange, stateChange, type DealState } from "./presales-history";

const open: DealState = { stage: "QUALIFYING", outcome: "OPEN", onHold: false };

describe("stateChange", () => {
  it("is null when stage, outcome and hold are unchanged", () => {
    expect(stateChange(open, { ...open })).toBeNull();
  });

  it("records a creation with no 'from' values", () => {
    expect(stateChange(null, open)).toEqual({ fromStage: null, toStage: "QUALIFYING", fromOutcome: null, toOutcome: "OPEN", fromOnHold: null, toOnHold: false });
  });

  it("records the whole before and after state for any change", () => {
    expect(stateChange(open, { ...open, stage: "PROPOSAL" })).toEqual({
      fromStage: "QUALIFYING",
      toStage: "PROPOSAL",
      fromOutcome: "OPEN",
      toOutcome: "OPEN",
      fromOnHold: false,
      toOnHold: false,
    });
    expect(stateChange(open, { ...open, onHold: true })?.toOnHold).toBe(true);
    expect(stateChange(open, { ...open, outcome: "LOST" })?.toOutcome).toBe("LOST");
  });

  it("ignores extra fields on the deal objects", () => {
    const before = { ...open, name: "A", estimatedValue: 1 };
    const after = { ...open, name: "B", estimatedValue: 2 };
    expect(stateChange(before, after)).toBeNull();
  });
});

describe("describeChange", () => {
  const row = (before: DealState | null, after: DealState) => describeChange(stateChange(before, after)!);

  it("describes each kind of change", () => {
    expect(row(null, open)).toBe("Created in Qualifying");
    expect(row(null, { ...open, onHold: true })).toBe("Created in Qualifying, on hold");
    expect(row(open, { ...open, stage: "NEGOTIATION" })).toBe("Qualifying → Negotiation");
    expect(row(open, { ...open, outcome: "WON" })).toBe("Marked Won");
    expect(row(open, { ...open, outcome: "LOST" })).toBe("Marked Lost");
    expect(row({ ...open, outcome: "LOST" }, open)).toBe("Reopened");
    expect(row(open, { ...open, onHold: true })).toBe("Put on hold");
    expect(row({ ...open, onHold: true }, open)).toBe("Taken off hold");
  });

  it("joins changes that happened together", () => {
    expect(row(open, { stage: "PROPOSAL", outcome: "OPEN", onHold: true })).toBe("Qualifying → Proposal · Put on hold");
  });
});
