import { describe, expect, it } from "vitest";
import { FLAG_DUE_NOT_READ, FLAG_NOT_IN_NOTES, MAX_CHUNK_CHARS, chunkNotes, meetingMessages, mergeMeetingDrafts, parseMeetingAnswer, uncoveredText } from "./meeting-notes-ai";

const meeting = new Date(2026, 11, 8); // Tuesday 8 Dec 2026
const people = [
  { id: "p1", name: "Rafi Ahmed" },
  { id: "p2", name: "Mitu Das" },
  { id: "p3", name: "Rafi Khan" },
  { id: "p4", name: "Nadia Islam" },
];
const notes =
  "Sprint 4 review with the client.\n\nMitu to share the UAT build with the client by Friday. We agreed to keep the mock API until the vendor sandbox is ready.\nNadia will chase the 3D assets before 15 Dec. Rafi to fix the login crash soon. The client may send the content late, which could delay the tour.";
const answer = (items: object[]) => `Here: ${JSON.stringify({ items })}`;

describe("chunkNotes", () => {
  it("keeps short notes whole and splits long ones at blank lines and lines, never mid-sentence", () => {
    expect(chunkNotes(notes)).toEqual([notes]);
    const para = "A sentence about the build. ".repeat(40).trim();
    const chunks = chunkNotes(`${para}\n\n${para}\n\n${para}`, 1200);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((c) => c.length <= 1200)).toBe(true);
    expect(chunks.every((c) => c.endsWith("build."))).toBe(true);
  });

  it("uses the default size", () => {
    expect(chunkNotes("x ".repeat(MAX_CHUNK_CHARS)).every((c) => c.length <= MAX_CHUNK_CHARS)).toBe(true);
  });

  it("sends the chunk after the prompt", () => {
    const [system, user] = meetingMessages("Mitu to send it.");
    expect(system.content).toMatch(/copied exactly/);
    expect(user.content).toBe("Notes:\nMitu to send it.");
  });
});

describe("parseMeetingAnswer", () => {
  it("matches owners to People, works out due dates from the meeting, and gives decisions no date", () => {
    const drafts = parseMeetingAnswer(
      answer([
        { kind: "action", text: "Share the UAT build with the client.", owner: "Mitu", due: "by Friday", quote: "Mitu to share the UAT build with the client by Friday" },
        { kind: "Decision", text: "Keep the mock API until the vendor sandbox is ready", owner: "", due: "Friday", quote: "We agreed to keep the mock API until the vendor sandbox is ready" },
        { kind: "action", text: "Chase the 3D assets", owner: "@Nadia", due: "15 Dec", quote: "Nadia will chase the 3D assets before 15 Dec" },
      ]),
      notes,
      meeting,
      people
    );
    expect(drafts.map((d) => [d.kind, d.text, d.ownerPersonId, d.unmatchedOwner, d.dueDate, d.flags, d.grounded])).toEqual([
      ["action", "Share the UAT build with the client", "p2", null, "2026-12-11", [], true],
      ["decision", "Keep the mock API until the vendor sandbox is ready", null, null, null, [], true],
      ["action", "Chase the 3D assets", "p4", null, "2026-12-15", [], true],
    ]);
  });

  it("keeps an ambiguous owner as typed, and drops owners and dates the notes don't mention", () => {
    const [rafi, invented] = parseMeetingAnswer(
      answer([
        { kind: "action", text: "Fix the login crash", owner: "Rafi", due: "soon", quote: "Rafi to fix the login crash soon" },
        { kind: "action", text: "Fix the login crash on Android", owner: "Karim", due: "Monday", quote: "Rafi to fix the login crash" },
      ]),
      notes,
      meeting,
      people
    );
    // Two people are called Rafi: the PM picks.
    expect(rafi).toMatchObject({ ownerPersonId: null, unmatchedOwner: "Rafi", dueDate: null, flags: [`${FLAG_DUE_NOT_READ}: "soon"`] });
    expect(invented).toMatchObject({ ownerPersonId: null, unmatchedOwner: null, dueDate: null, flags: [] });
  });

  it("flags and unticks an item whose quote isn't in the notes, and drops prompt echoes, unknown kinds and empty items", () => {
    const drafts = parseMeetingAnswer(
      answer([
        { kind: "action", text: "Share the UAT build", owner: "", due: "", quote: "Mitu promised to deliver the build tonight" },
        { kind: "action", text: "Book the demo room", owner: "Karim", due: "", quote: "Karim will book the demo room" },
        { kind: "question", text: "Who owns the sandbox?", owner: "", due: "", quote: "" },
        { kind: "risk", text: "", owner: "", due: "", quote: "" },
      ]),
      notes,
      meeting,
      people
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ grounded: false, flags: [FLAG_NOT_IN_NOTES] });
  });

  it("drops owners that aren't a name and makes an owned job an action", () => {
    const [team, client, load] = parseMeetingAnswer(
      answer([
        { kind: "decision", text: "Keep the mock API", owner: "Team", due: "", quote: "We agreed to keep the mock API" },
        { kind: "risk", text: "Content may arrive late", owner: "the client", due: "", quote: "The client may send the content late" },
        { kind: "decision", text: "Mitu to share the UAT build", owner: "Mitu", due: "Friday", quote: "Mitu to share the UAT build with the client by Friday" },
      ]),
      notes,
      meeting,
      people
    );
    expect([team.ownerPersonId, team.unmatchedOwner, client.ownerPersonId, client.unmatchedOwner]).toEqual([null, null, null, null]);
    expect(load).toMatchObject({ kind: "action", text: "Share the UAT build", ownerPersonId: "p2", dueDate: "2026-12-11" });
    const [vague] = parseMeetingAnswer(answer([{ kind: "action", text: "Chase the 3D assets", owner: "client's team", due: "", quote: "Nadia will chase the 3D assets" }]), `${notes} The client's team said hi.`, meeting, people);
    expect(vague.unmatchedOwner).toBeNull();
  });

  it("throws on an answer that isn't JSON", () => {
    expect(() => parseMeetingAnswer("No items.", notes, meeting, people)).toThrow(/JSON/);
  });
});

describe("uncoveredText", () => {
  it("returns the lines that read like an item but no item quotes", () => {
    const drafts = parseMeetingAnswer(
      answer([{ kind: "action", text: "Share the UAT build with the client", owner: "Mitu", due: "Friday", quote: "Mitu to share the UAT build with the client by Friday" }]),
      notes,
      meeting,
      people
    );
    expect(uncoveredText(notes, drafts).split("\n")).toEqual([
      "We agreed to keep the mock API until the vendor sandbox is ready.",
      "Nadia will chase the 3D assets before 15 Dec.",
      "Rafi to fix the login crash soon.",
      "The client may send the content late, which could delay the tour.",
    ]);
    expect(uncoveredText("- Attendees: Nadia, Mitu\n- Lunch was good", [])).toBe("");
  });
});

describe("mergeMeetingDrafts", () => {
  it("drops repeats across chunks (whatever the kind) and follows the notes' order", () => {
    const a = parseMeetingAnswer(answer([{ kind: "risk", text: "Client content may arrive late", owner: "", due: "", quote: "The client may send the content late" }]), notes, meeting, people);
    const b = parseMeetingAnswer(
      answer([
        { kind: "action", text: "Share the UAT build with the client", owner: "Mitu", due: "", quote: "Mitu to share the UAT build" },
        { kind: "decision", text: "Possible risk: client content may arrive late.", owner: "", due: "", quote: "The client may send the content late" },
      ]),
      notes,
      meeting,
      people
    );
    const merged = mergeMeetingDrafts([a, b], notes);
    expect(merged.map((d) => [d.kind, d.line])).toEqual([
      ["action", 3],
      ["risk", 4],
    ]);
  });
});
