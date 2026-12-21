import { describe, expect, it } from "vitest";
import { HITS_PER_GROUP, cleanQuery, escapeLike, matchScore, queryWords, rankGroups, searchPlaceholder, searchableTypes, type SearchCandidate } from "./search-core";

const row = (label: string, over: Partial<SearchCandidate> = {}): SearchCandidate => ({ id: label, label, detail: null, tag: null, href: `/${label}`, also: [], ...over });

describe("searchableTypes", () => {
  it("matches who can open each page", () => {
    expect(searchableTypes("ADMIN")).toEqual(["project", "deal", "client", "person"]);
    expect(searchableTypes("TPM")).toEqual(["project", "deal", "client", "person"]);
    expect(searchableTypes("PROGRAM_MANAGER")).toEqual(["project", "deal", "client", "person"]);
    // A PM sees deals and people, but not the client pages.
    expect(searchableTypes("PM")).toEqual(["project", "deal", "person"]);
  });
  it("gives clients, guests and team members projects only", () => {
    for (const role of ["CLIENT", "LIMITED", "TEAM_MEMBER"] as const) expect(searchableTypes(role)).toEqual(["project"]);
  });
  it("names only those types in the search box", () => {
    expect(searchPlaceholder("ADMIN")).toBe("Search projects, deals, clients and people…");
    expect(searchPlaceholder("PM")).toBe("Search projects, deals and people…");
    expect(searchPlaceholder("CLIENT")).toBe("Search projects…");
  });
});

describe("reading a query", () => {
  it("tidies spaces and splits into lower-case words, each once", () => {
    expect(cleanQuery("  VR \n  Campus ")).toBe("VR Campus");
    expect(queryWords("  VR   Campus vr ")).toEqual(["vr", "campus"]);
  });
  it("needs at least two characters", () => {
    expect(queryWords("")).toEqual([]);
    expect(queryWords(null)).toEqual([]);
    expect(queryWords(" a ")).toEqual([]);
    expect(queryWords("vr")).toEqual(["vr"]);
  });
  it("limits the length and the number of words", () => {
    expect(cleanQuery("x".repeat(500))).toHaveLength(100);
    expect(queryWords("a b c d e f g h")).toHaveLength(6);
  });
  it("makes LIKE wildcards ordinary characters", () => {
    expect(escapeLike("100%_a\\b")).toBe("100\\%\\_a\\\\b");
    expect(escapeLike("campus")).toBe("campus");
  });
});

describe("matchScore", () => {
  it("prefers exact, then the start, then word starts, then inside a word, then other text", () => {
    expect(matchScore("VR Campus", [], ["vr", "campus"])).toBe(0);
    expect(matchScore("VR Campus Phase 2", [], ["vr", "campus"])).toBe(1);
    expect(matchScore("Glenrich VR Campus", [], ["campus"])).toBe(2);
    expect(matchScore("Glenrich (VR) Campus", [], ["camp", "vr"])).toBe(2);
    expect(matchScore("Glenrich", [], ["rich"])).toBe(3);
    expect(matchScore("VR Campus", ["Glenrich School"], ["glenrich"])).toBe(4);
  });
  it("finds words split between the name and the other text", () => {
    expect(matchScore("VR Campus", ["Glenrich School"], ["glenrich", "vr"])).toBe(4);
  });
  it("needs every word", () => {
    expect(matchScore("VR Campus", [null, undefined], ["vr", "museum"])).toBeNull();
    expect(matchScore("VR Campus", [], [])).toBeNull();
  });
  it("handles letters outside English", () => {
    expect(matchScore("São Écran", [], ["écran"])).toBe(2);
    expect(matchScore("éécran", [], ["écran"])).toBe(3);
  });
});

describe("rankGroups", () => {
  it("sorts by match, then live before closed, then name", () => {
    const [g] = rankGroups([{ type: "project", candidates: [row("Big Atlas"), row("Atlas Old", { tag: "Archived" }), row("Atlas Two"), row("Atlas"), row("Atlas One")] }], ["atlas"]);
    expect(g.hits.map((h) => h.label)).toEqual(["Atlas", "Atlas One", "Atlas Two", "Atlas Old", "Big Atlas"]);
  });
  it("puts the type with the closest match first and drops empty ones", () => {
    const groups = rankGroups(
      [
        { type: "project", candidates: [row("Portal", { also: ["Acme Ltd."] })] },
        { type: "deal", candidates: [row("Other")] },
        { type: "client", candidates: [row("Acme Ltd.")] },
      ],
      ["acme"]
    );
    expect(groups.map((g) => g.type)).toEqual(["client", "project"]);
  });
  it("keeps the given order on a tie, and counts what isn't listed", () => {
    const many = Array.from({ length: HITS_PER_GROUP + 3 }, (_, i) => row(`Atlas ${i}`));
    const groups = rankGroups([{ type: "project", candidates: many }, { type: "deal", candidates: [row("Atlas deal")] }], ["atlas"]);
    expect(groups.map((g) => [g.type, g.hits.length, g.more])).toEqual([["project", HITS_PER_GROUP, 3], ["deal", 1, 0]]);
  });
  it("doesn't send the extra match text to the browser", () => {
    const [g] = rankGroups([{ type: "person", candidates: [row("Ann", { also: ["ann@x.com"] })] }], ["ann"]);
    expect(g.hits[0]).not.toHaveProperty("also");
  });
});
