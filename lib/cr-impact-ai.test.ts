import { describe, expect, it } from "vitest";
import {
  FLAG_IN_WBS,
  FLAG_SIZE,
  FLAG_UNRELATED,
  IMPACT_HEADING,
  alsoCheck,
  crImpactMessages,
  impactManDays,
  impactText,
  looksLikeImpact,
  parseImpactAnswer,
  pickCandidates,
  withImpact,
  type ImpactRow,
  type WbsRef,
} from "./cr-impact-ai";
import { keywords } from "./ai-text";

const wbs: WbsRef[] = [
  { wbsNumber: "2.10", title: "Order history page" },
  { wbsNumber: "1.1", title: "Login screen" },
  { wbsNumber: "2.1", title: "Checkout page" },
  { wbsNumber: "2.2", title: "Card payment through Stripe" },
  { wbsNumber: "2.3", title: "Order confirmation email" },
  { wbsNumber: "3.1", title: "Tour playback, dwell & resume" },
];
const request = "Let shoppers pay with Apple Pay at checkout and get the receipt by email.";
const answer = (o: object) => `Sure: ${JSON.stringify(o)}`;

describe("pickCandidates", () => {
  it("sends a small WBS whole, in WBS order", () => {
    expect(pickCandidates(request, wbs).map((t) => t.wbsNumber)).toEqual(["1.1", "2.1", "2.2", "2.3", "2.10", "3.1"]);
  });

  it("sends the best matches of a big WBS, rare words first, and nothing sharing no word", () => {
    const big = [...wbs, ...Array.from({ length: 40 }, (_, i) => ({ wbsNumber: `9.${i + 1}`, title: `Checkout analytics report ${i + 1}` }))];
    const picked = pickCandidates(request, big, 4).map((t) => t.wbsNumber);
    // "payment" and "email" are rare; "checkout" is in 41 titles.
    expect(picked).toContain("2.2");
    expect(picked).toContain("2.3");
    expect(picked).not.toContain("1.1");
    expect(picked).toHaveLength(4);
  });

  it("puts the request and the items in the prompt", () => {
    const [, user] = crImpactMessages(request, wbs.slice(0, 2));
    expect(user.content).toBe(`Change request:\n${request}\n\nWBS items:\n2.10 Order history page\n1.1 Login screen`);
    expect(crImpactMessages(request, [])[1].content).toMatch(/no WBS items share words/);
  });

  it("keeps words of three letters or more, without filler", () => {
    expect(keywords("Add a new PDF export for the users")).toEqual(["pdf", "export"]);
  });
});

describe("parseImpactAnswer", () => {
  it("keeps known WBS numbers with their sizes, drops made-up ones, and lists new work after", () => {
    const { rows, dropped } = parseImpactAnswer(
      answer({
        affected: [
          { wbs: "2.2", size: "M", change: "Take Apple Pay through Stripe." },
          { wbs: "WBS 2.1", size: "s", change: "Add an Apple Pay button" },
          { wbs: "7.7", size: "L", change: "Rebuild everything" },
          { wbs: "2.2", size: "L", change: "again" },
        ],
        newWork: [{ name: "Apple Pay merchant set-up", size: "S" }],
      }),
      request,
      wbs,
      wbs
    );
    expect(dropped).toBe(1);
    expect(rows.map((r) => [r.wbsNumber, r.title, r.size, r.change, r.include])).toEqual([
      ["2.1", "Checkout page", "S", "Add an Apple Pay button", true],
      ["2.2", "Card payment through Stripe", "M", "Take Apple Pay through Stripe", true],
      [null, "Apple Pay merchant set-up", "S", "", true],
    ]);
  });

  it("flags and unticks what shares no word with the request, judging the title, not the model's words", () => {
    const { rows } = parseImpactAnswer(
      answer({ affected: [{ wbs: "1.1", size: "M", change: "Let shoppers pay with Apple Pay" }], newWork: [{ name: "Rewrite the database layer", size: "L" }] }),
      request,
      wbs,
      wbs
    );
    expect(rows.map((r) => [r.include, r.flags])).toEqual([
      [false, [FLAG_UNRELATED]],
      [false, [FLAG_UNRELATED]],
    ]);
  });

  it("makes new work with a WBS item's exact title that item, and flags work like a listed item", () => {
    const { rows } = parseImpactAnswer(
      answer({
        affected: [{ wbs: "2.2", size: "M", change: "Apple Pay" }],
        newWork: [
          { name: "Order confirmation email", size: "S" },
          { name: "Apple Pay card payment through Stripe", size: "M" },
          { name: "Apple Pay receipt", size: "" },
        ],
      }),
      request,
      wbs,
      wbs
    );
    expect(rows.map((r) => [r.wbsNumber, r.size, r.include, r.flags])).toEqual([
      ["2.2", "M", true, []],
      ["2.3", "S", true, [FLAG_IN_WBS]],
      [null, "M", false, ["Like 2.2 Card payment through Stripe, already listed: new work, or the same item?"]],
      [null, "M", true, [FLAG_SIZE]],
    ]);
  });

  it("throws on an answer that isn't JSON", () => {
    expect(() => parseImpactAnswer("Nothing changes.", request, wbs, wbs)).toThrow(/JSON/);
  });
});

const row = (over: Partial<ImpactRow>): ImpactRow => ({ key: "k", wbsNumber: "2.1", title: "Checkout page", size: "M", change: "", flags: [], include: true, ...over });

describe("looksLikeImpact", () => {
  it("asks again for an empty list or one marking most of the WBS shown", () => {
    expect(looksLikeImpact([row({})], 6)).toBe(true);
    expect(looksLikeImpact([], 6)).toBe(false);
    expect(looksLikeImpact(Array.from({ length: 9 }, () => row({})), 10)).toBe(false);
    expect(looksLikeImpact(Array.from({ length: 9 }, () => row({})), 40)).toBe(true);
    expect(looksLikeImpact(Array.from({ length: 13 }, () => row({})), 100)).toBe(false);
  });
});

describe("alsoCheck", () => {
  it("suggests unpicked items sharing a long rare word, unticked, and never one already listed", () => {
    const resume = "Visitors pause the tour and resume it later.";
    const [s] = alsoCheck(resume, wbs, []);
    expect(s).toMatchObject({ wbsNumber: "3.1", include: false, size: "S" });
    // In a WBS this small, "tour" is rare too.
    expect(s.flags[0]).toMatch(/shares words with the request \(tour, resume\)/);
    expect(alsoCheck(resume, wbs, [row({ wbsNumber: "3.1" })])).toEqual([]);
    // "tour" is short: on its own it suggests nothing.
    expect(alsoCheck("Change the tour.", wbs, [])).toEqual([]);
  });
});

describe("saving", () => {
  const rows = [
    row({ wbsNumber: "2.1", title: "Checkout page", size: "S", change: "Apple Pay button" }),
    row({ wbsNumber: null, title: "Apple Pay set-up", size: "M" }),
    row({ wbsNumber: "1.1", title: "Login screen", size: "L", include: false }),
  ];

  it("adds up the ticked rows from the size table", () => {
    expect(impactManDays(rows)).toBe(4);
    expect(impactManDays(rows, { S: 0.5, M: 2, L: 5 })).toBe(2.5);
  });

  it("writes the ticked rows as a list, replacing one saved before", () => {
    const text = impactText(rows);
    expect(text).toBe(`${IMPACT_HEADING}\n- 2.1 Checkout page — S: Apple Pay button\n- New: Apple Pay set-up — M`);
    expect(withImpact("Client wants Apple Pay.", text)).toBe(`Client wants Apple Pay.\n\n${text}`);
    expect(withImpact(`Client wants Apple Pay.\n\n${IMPACT_HEADING}\n- old line`, text)).toBe(`Client wants Apple Pay.\n\n${text}`);
    expect(withImpact(null, text)).toBe(text);
    expect(impactText([])).toBe("");
  });
});
