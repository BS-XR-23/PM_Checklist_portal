import { describe, it, expect } from "vitest";
import { confirmLabelFor, isDangerous, splitQuestion } from "./confirm-dialog";

describe("splitQuestion", () => {
  it("makes the first sentence the title and the rest the explanation", () => {
    expect(splitQuestion("Delete this project? It can be restored later from the Deleted tab.")).toEqual({
      title: "Delete this project?",
      body: "It can be restored later from the Deleted tab.",
    });
  });

  it("keeps a one-sentence question whole", () => {
    expect(splitQuestion("Delete this report?")).toEqual({ title: "Delete this report?", body: "" });
  });

  it("doesn't split inside a quoted name", () => {
    expect(splitQuestion('Delete "Fix v1.2 build"? This can\'t be undone.').title).toBe('Delete "Fix v1.2 build"?');
  });
});

describe("confirmLabelFor", () => {
  it("names the button after the question's verb", () => {
    expect(confirmLabelFor("Delete this decision?")).toBe("Delete");
    expect(confirmLabelFor("Permanently delete this project? This cannot be undone.")).toBe("Delete");
    expect(confirmLabelFor('Close "Sprint 4"? This freezes its PV/EV/AV.')).toBe("Close");
    expect(confirmLabelFor("Turn off your calendar link?")).toBe("Turn off");
  });

  it("falls back to Continue", () => {
    expect(confirmLabelFor("Running again rebuilds the draft and drops your edits to it. Continue?")).toBe("Continue");
  });
});

describe("isDangerous", () => {
  it("is true for destructive questions only", () => {
    expect(isDangerous("Delete this lesson?")).toBe(true);
    expect(isDangerous("Permanently delete this opportunity?")).toBe(true);
    expect(isDangerous("Remove Ana from this staffing plan?")).toBe(true);
    expect(isDangerous('Start "Sprint 1"? PV/EV/AV tracking begins now.')).toBe(false);
    expect(isDangerous("Mark this report as sent to the client?")).toBe(false);
  });
});
