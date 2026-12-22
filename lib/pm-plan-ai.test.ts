import { describe, expect, it } from "vitest";
import {
  CHARTER_DRAFT_FIELDS,
  FLAG_ALSO_IN,
  FLAG_NOT_IN_BRIEF,
  MAX_BRIEF_CHARS,
  MAX_ITEMS,
  charterMessages,
  draftHtml,
  draftSize,
  isCharterDraftField,
  mergeDraft,
  numberFlag,
  parseCharterAnswer,
  plainText,
  type DraftLine,
} from "./pm-plan-ai";

const brief =
  "Northwind Museum wants a VR tour of its dinosaur hall for Quest 3, ready for the school holidays starting 20 June. Visitors pick a guide, walk through six exhibits and answer a short quiz. Multiplayer is not needed in phase 1. The museum provides 3D scans of the skeletons by the end of April. Target: 2,000 sessions in the first month.";
const answer = (o: object) => `Sure: ${JSON.stringify(o)}`;
const texts = (rows: DraftLine[]) => rows.map((r) => r.text);

describe("charterMessages", () => {
  it("sends the project name and the brief after the prompt, cut to the limit", () => {
    const [system, user] = charterMessages(`${brief} ${"x".repeat(MAX_BRIEF_CHARS)}`, "Dino VR");
    expect(system.content).toMatch(/Only what the brief says/);
    expect(user.content.startsWith("Project: Dino VR\n\nBrief:\nNorthwind Museum")).toBe(true);
    expect(user.content.length).toBeLessThanOrEqual(MAX_BRIEF_CHARS + 40);
    expect(charterMessages("Short brief.")[1].content).toBe("Brief:\nShort brief.");
  });
});

describe("parseCharterAnswer", () => {
  it("keeps lines the brief supports, ticked, in every field", () => {
    const { draft, dropped } = parseCharterAnswer(
      answer({
        objective: "Build a VR tour of the Northwind Museum dinosaur hall for Quest 3, ready for the school holidays.",
        scopeIn: ["- Guide selection", "Walk through six exhibits", "Short quiz"],
        scopeOut: ["Multiplayer (phase 1)"],
        successCriteria: ["Ready before 20 June", "2,000 sessions in the first month"],
        assumptions: ["The museum provides 3D scans of the skeletons by the end of April"],
      }),
      brief
    );
    expect(dropped).toBe(0);
    expect(texts(draft.charterScopeIn)).toEqual(["Guide selection", "Walk through six exhibits", "Short quiz"]);
    expect(draft.charterObjective).toHaveLength(1);
    for (const d of CHARTER_DRAFT_FIELDS) expect(draft[d.field].every((l) => l.include && l.flags.length === 0)).toBe(true);
    expect(draftSize(draft)).toBe(8);
  });

  it("flags and unticks a line mostly not in the brief, and a number the brief doesn't give", () => {
    const { draft } = parseCharterAnswer(
      answer({
        objective: "VR tour of the dinosaur hall",
        scopeIn: ["Leaderboard with social login and push notifications"],
        scopeOut: [],
        successCriteria: ["5,000 sessions in the first month", "4.5 star rating"],
        assumptions: [],
      }),
      brief
    );
    expect(draft.charterScopeIn[0]).toMatchObject({ include: false, flags: [FLAG_NOT_IN_BRIEF] });
    expect(draft.charterSuccessCriteria[0]).toMatchObject({ include: false, flags: [numberFlag([5000])] });
    expect(draft.charterSuccessCriteria[1].flags).toContain(numberFlag([4.5]));
    expect(draft.charterObjective[0].include).toBe(true);
  });

  it("drops a copy of the prompt's example, repeats, and blank lines; caps each list", () => {
    const many = Array.from({ length: 14 }, (_, i) => `Exhibit ${["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen"][i]} walk through`);
    const { draft, dropped } = parseCharterAnswer(
      answer({
        objective: "",
        scopeIn: ["Appointment reminders", "Short quiz", "short quiz.", "", ...many],
        scopeOut: ["A web version"],
        successCriteria: [],
        assumptions: [],
      }),
      brief
    );
    expect(dropped).toBe(2);
    expect(draft.charterObjective).toEqual([]);
    expect(draft.charterScopeOut).toEqual([]);
    expect(draft.charterScopeIn[0].text).toBe("Short quiz");
    expect(draft.charterScopeIn).toHaveLength(MAX_ITEMS);
  });

  it("keeps an example line the brief itself says", () => {
    const { draft, dropped } = parseCharterAnswer(answer({ objective: "", scopeIn: ["Appointment reminders"], scopeOut: [], successCriteria: [], assumptions: [] }), "The app sends appointment reminders.");
    expect(dropped).toBe(0);
    expect(texts(draft.charterScopeIn)).toEqual(["Appointment reminders"]);
  });

  it("flags a line in both scope in and scope out on the out side", () => {
    const { draft } = parseCharterAnswer(answer({ objective: "", scopeIn: ["Multiplayer"], scopeOut: ["Multiplayer."], successCriteria: [], assumptions: [] }), brief);
    expect(draft.charterScopeIn[0].include).toBe(true);
    expect(draft.charterScopeOut[0]).toMatchObject({ include: false, flags: [FLAG_ALSO_IN] });
  });

  it("accepts a list given as one string and an objective given as a list", () => {
    const { draft } = parseCharterAnswer(
      answer({ objective: ["VR tour of the dinosaur hall.", "For Quest 3."], scopeIn: "Guide selection\nShort quiz; Six exhibits", scopeOut: null, successCriteria: [], assumptions: [] }),
      brief
    );
    expect(texts(draft.charterObjective)).toEqual(["VR tour of the dinosaur hall. For Quest 3."]);
    expect(texts(draft.charterScopeIn)).toEqual(["Guide selection", "Short quiz", "Six exhibits"]);
    expect(draft.charterScopeOut).toEqual([]);
  });

  it("throws on an answer that isn't JSON", () => {
    expect(() => parseCharterAnswer("I can't help with that.", brief)).toThrow(/JSON/);
  });
});

describe("draftHtml, mergeDraft and plainText", () => {
  const rows: DraftLine[] = [
    { key: "a", text: "Guide <selection> & quiz", flags: [], include: true },
    { key: "b", text: "Leaderboard", flags: [FLAG_NOT_IN_BRIEF], include: false },
    { key: "c", text: "  ", flags: [], include: true },
  ];

  it("writes the ticked lines as a list, or a paragraph for the objective, escaped", () => {
    expect(draftHtml("charterScopeIn", rows)).toBe("<ul><li>Guide &lt;selection&gt; &amp; quiz</li></ul>");
    expect(draftHtml("charterObjective", rows)).toBe("<p>Guide &lt;selection&gt; &amp; quiz</p>");
    expect(draftHtml("charterScopeOut", [rows[1]])).toBe("");
  });

  it("replaces, adds below, fills an empty field, and never blanks one", () => {
    expect(mergeDraft("<p>Old</p>", "<ul><li>New</li></ul>", "replace")).toBe("<ul><li>New</li></ul>");
    expect(mergeDraft("<p>Old</p>", "<ul><li>New</li></ul>", "add")).toBe("<p>Old</p><ul><li>New</li></ul>");
    expect(mergeDraft("<p></p>", "<p>New</p>", "add")).toBe("<p>New</p>");
    expect(mergeDraft(null, "<p>New</p>", "add")).toBe("<p>New</p>");
    expect(mergeDraft("<p>Old</p>", "", "replace")).toBe("<p>Old</p>");
  });

  it("reads a field as empty when only tags are left", () => {
    expect(plainText("<p>&nbsp;</p><p></p>")).toBe("");
    expect(plainText("<ul><li>One</li><li>Two</li></ul>")).toBe("One Two");
  });

  it("knows the drafted fields", () => {
    expect(isCharterDraftField("charterScopeOut")).toBe(true);
    expect(isCharterDraftField("charterBudget")).toBe(false);
  });
});
