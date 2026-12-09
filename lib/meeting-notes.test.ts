import { describe, it, expect } from "vitest";
import { parseDueDate, parseMeetingNotes } from "./meeting-notes";

const meeting = new Date(2026, 11, 8); // Tuesday 8 Dec 2026
const people = [
  { id: "p1", name: "Rafi Ahmed" },
  { id: "p2", name: "Mitu Das" },
  { id: "p3", name: "Rafi Khan" },
];
const ymd = (d: Date | null) => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : null);

describe("parseDueDate", () => {
  it("reads dates and relative days from the meeting date", () => {
    expect(ymd(parseDueDate("2026-12-15", meeting))).toBe("2026-12-15");
    expect(ymd(parseDueDate("15/12", meeting))).toBe("2026-12-15");
    expect(ymd(parseDueDate("15/12/2026", meeting))).toBe("2026-12-15");
    expect(ymd(parseDueDate("15 Dec", meeting))).toBe("2026-12-15");
    expect(ymd(parseDueDate("Dec 15th", meeting))).toBe("2026-12-15");
    expect(ymd(parseDueDate("5 Jan", meeting))).toBe("2027-01-05"); // next one after the meeting
    expect(ymd(parseDueDate("tomorrow", meeting))).toBe("2026-12-09");
    expect(ymd(parseDueDate("Friday", meeting))).toBe("2026-12-11");
    expect(ymd(parseDueDate("Tuesday", meeting))).toBe("2026-12-15"); // not the meeting day itself
    expect(ymd(parseDueDate("next Friday", meeting))).toBe("2026-12-18");
    expect(ymd(parseDueDate("EOW", meeting))).toBe("2026-12-10"); // Thursday
    expect(ymd(parseDueDate("end of month", meeting))).toBe("2026-12-31");
    expect(parseDueDate("31/02", meeting)).toBeNull(); // no 31 February in any year
    expect(parseDueDate("someday", meeting)).toBeNull();
  });
});

describe("parseMeetingNotes", () => {
  it("turns prefixed lines into drafts with owner and due date", () => {
    const { drafts, ignoredLines } = parseMeetingNotes(
      [
        "Sprint review with client",
        "- Action: Send the UAT build @Mitu by Friday",
        "* Decision: Go with the vendor's mock API @\"Rafi Ahmed\"",
        "1. Risk: Content may arrive late @Rafi_Ahmed",
        "AI: Update the WBS @Mitu Das by 15/12.",
        "Agreed - demo every second Thursday",
        "Todo: chase invoice @Rafi by tomorrow",
      ].join("\n"),
      meeting,
      people
    );
    expect(ignoredLines).toBe(1);
    expect(drafts).toEqual([
      { line: 2, kind: "action", text: "Send the UAT build", ownerPersonId: "p2", unmatchedOwner: null, dueDate: "2026-12-11" },
      { line: 3, kind: "decision", text: "Go with the vendor's mock API", ownerPersonId: "p1", unmatchedOwner: null, dueDate: null },
      { line: 4, kind: "risk", text: "Content may arrive late", ownerPersonId: "p1", unmatchedOwner: null, dueDate: null },
      { line: 5, kind: "action", text: "Update the WBS", ownerPersonId: "p2", unmatchedOwner: null, dueDate: "2026-12-15" },
      { line: 6, kind: "decision", text: "demo every second Thursday", ownerPersonId: null, unmatchedOwner: null, dueDate: null },
      { line: 7, kind: "action", text: "chase invoice", ownerPersonId: null, unmatchedOwner: "Rafi", dueDate: "2026-12-09" },
    ]);
  });
  it("keeps 'by' that isn't a date in the text", () => {
    const { drafts } = parseMeetingNotes("Action: review designs by the client team", meeting, people);
    expect(drafts[0]).toMatchObject({ text: "review designs by the client team", dueDate: null });
  });
  it("ignores everything else", () => {
    expect(parseMeetingNotes("Notes\n\nAttendees: Rafi, Mitu\n", meeting, people)).toEqual({ drafts: [], ignoredLines: 2 });
  });
});
