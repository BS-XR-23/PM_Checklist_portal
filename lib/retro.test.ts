import { describe, it, expect } from "vitest";
import { DEFAULT_OPEN_HOURS, MAX_OPEN_HOURS, RETRO_FORMAT_BY_KEY, clampOpenHours, cleanCard, cleanColumns, cleanRating, isRetroOpen, summarizeRetro, MAX_CARD_LENGTH } from "./retro";

describe("isRetroOpen", () => {
  const now = new Date("2026-12-08T10:00:00Z");
  it("is open until closed or expired", () => {
    expect(isRetroOpen({ closedAt: null, expiresAt: new Date("2026-12-09T00:00:00Z") }, now)).toBe(true);
    expect(isRetroOpen({ closedAt: new Date("2026-12-08T09:00:00Z"), expiresAt: new Date("2026-12-09T00:00:00Z") }, now)).toBe(false);
    expect(isRetroOpen({ closedAt: null, expiresAt: new Date("2026-12-08T10:00:00Z") }, now)).toBe(false);
  });
});

describe("clampOpenHours", () => {
  it("defaults to 8 hours and allows 1 to 48", () => {
    expect(DEFAULT_OPEN_HOURS).toBe(8);
    expect(MAX_OPEN_HOURS).toBe(48);
    expect(clampOpenHours(undefined)).toBe(8);
    expect(clampOpenHours(Number.NaN)).toBe(8);
    expect(clampOpenHours(0)).toBe(1);
    expect(clampOpenHours(12.7)).toBe(12);
    expect(clampOpenHours(500)).toBe(48);
  });
});

describe("cleanColumns", () => {
  const f = RETRO_FORMAT_BY_KEY["start-stop-continue"];
  it("keeps the PM's labels, trimmed, up to five", () => {
    expect(cleanColumns([" Keep ", "Drop", ""], f)).toEqual(["Keep", "Drop"]);
    expect(cleanColumns(["a", "b", "c", "d", "e", "f"], f)).toHaveLength(5);
  });
  it("falls back to the format's columns when fewer than two are given", () => {
    expect(cleanColumns(["Only one"], f)).toEqual(["Start", "Stop", "Continue"]);
    expect(cleanColumns(undefined, f)).toEqual(["Start", "Stop", "Continue"]);
  });
});

describe("cleanCard", () => {
  it("trims and accepts a valid card, anonymous by default", () => {
    expect(cleanCard({ column: 1, text: "  More pairing  ", authorName: "  " }, 3)).toEqual({ column: 1, text: "More pairing", authorName: null });
    expect(cleanCard({ column: 0, text: "x", authorName: "Rafi" }, 3).authorName).toBe("Rafi");
  });
  it("rejects empty, too long, or out-of-range cards", () => {
    expect(() => cleanCard({ column: 0, text: "   " }, 3)).toThrow();
    expect(() => cleanCard({ column: 0, text: "a".repeat(MAX_CARD_LENGTH + 1) }, 3)).toThrow();
    expect(() => cleanCard({ column: 3, text: "x" }, 3)).toThrow();
    expect(() => cleanCard({ column: -1, text: "x" }, 3)).toThrow();
    expect(() => cleanCard({ column: 1.5, text: "x" }, 3)).toThrow();
  });
});

describe("cleanRating", () => {
  it("accepts 1-5 only", () => {
    expect(cleanRating(4)).toBe(4);
    expect(() => cleanRating(0)).toThrow();
    expect(() => cleanRating(6)).toThrow();
    expect(() => cleanRating(2.5)).toThrow();
  });
});

describe("summarizeRetro", () => {
  it("counts visible cards, people, votes and the average rating", () => {
    const s = summarizeRetro({
      columns: ["Went well", "To improve"],
      cards: [
        { id: "a", column: 0, text: "Demo went well", hidden: false, actionItemId: null },
        { id: "b", column: 1, text: "Flaky CI", hidden: false, actionItemId: "ai1" },
        { id: "c", column: 1, text: "spam", hidden: true, actionItemId: null },
      ],
      votes: [
        { cardId: "b", voterKey: "v1" },
        { cardId: "b", voterKey: "v2" },
        { cardId: "a", voterKey: "v1" },
        { cardId: "c", voterKey: "v3" },
      ],
      ratings: [
        { voterKey: "v1", rating: 4 },
        { voterKey: "v2", rating: 3 },
      ],
      cardAuthors: ["v1", "v4"],
    });
    expect(s.cards).toBe(2);
    expect(s.participants).toBe(4);
    expect(s.averageRating).toBe(3.5);
    expect(s.topCards[0]).toEqual({ text: "Flaky CI", column: "To improve", votes: 2 });
    expect(s.topCards.find((c) => c.text === "spam")).toBeUndefined();
    expect(s.actionItems).toBe(1);
  });
  it("has no average without ratings", () => {
    expect(summarizeRetro({ columns: [], cards: [], votes: [], ratings: [], cardAuthors: [] }).averageRating).toBeNull();
  });
});
