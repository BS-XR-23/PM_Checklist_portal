import { describe, expect, it } from "vitest";
import { cleanClientName, clientNameKey, clientSimilarity, likelyDuplicates, looseClientKey, mergedNotes, similarClientNames, validateClientName, validateContact } from "@/lib/client-core";

describe("client names", () => {
  it("cleans and keys names the way the backfill does", () => {
    expect(cleanClientName("  Acme   Ltd ")).toBe("Acme Ltd");
    expect(clientNameKey(" ACME  ltd")).toBe("acme ltd");
    expect(clientNameKey(null)).toBe("");
  });
  it("refuses an empty or very long name", () => {
    expect(() => validateClientName("   ")).toThrow("Enter the client's name.");
    expect(() => validateClientName("x".repeat(201))).toThrow("under 200");
    expect(validateClientName(" Glenrich  School ")).toBe("Glenrich School");
  });
});

describe("likely duplicates", () => {
  it("ignores company suffixes, punctuation, case and accents", () => {
    expect(looseClientKey("ACME Ltd.")).toBe("acme");
    expect(looseClientKey("Acme Limited (BD)")).toBe("acme");
    expect(looseClientKey("Café & Co")).toBe("cafe");
    expect(looseClientKey("Ltd")).toBe("");
  });
  it("groups matching clients, largest group first, and skips singles", () => {
    const groups = likelyDuplicates([
      { id: "1", name: "Acme" },
      { id: "2", name: "ACME Ltd" },
      { id: "3", name: "Glenrich" },
      { id: "4", name: "Acme Limited" },
      { id: "5", name: "Beta Corp" },
      { id: "6", name: "beta" },
    ]);
    expect(groups.map((g) => g.map((c) => c.id))).toEqual([["1", "2", "4"], ["5", "6"]]);
  });
});

describe("contacts", () => {
  it("cleans values and keeps empty ones as null", () => {
    expect(validateContact({ name: " Rina  Das ", role: "", email: " Rina@Client.com ", phone: "+880 1711-000000" })).toEqual({
      name: "Rina Das",
      role: null,
      email: "rina@client.com",
      phone: "+880 1711-000000",
    });
  });
  it("refuses a missing name, a bad email or a bad phone", () => {
    expect(() => validateContact({ name: "", role: "", email: "", phone: "" })).toThrow("contact's name");
    expect(() => validateContact({ name: "A", role: "", email: "not-an-email", phone: "" })).toThrow("email");
    expect(() => validateContact({ name: "A", role: "", email: "", phone: "call me" })).toThrow("phone");
  });
});

describe("mergedNotes", () => {
  it("keeps the target's notes and adds each merged client's under its name", () => {
    expect(mergedNotes({ notes: "Main" }, [{ name: "ACME Ltd", notes: "Pays late" }, { name: "Acme BD", notes: null }])).toBe("Main\n\nFrom ACME Ltd:\nPays late");
    expect(mergedNotes({ notes: null }, [])).toBeNull();
  });
});

describe("similar client names", () => {
  const NAMES = ["Akij Ceramics", "Glenrich International School", "Dubai Economic Department", "Atlas Museum", "Atlas VR Tour", "Northwind Rail", "ACME Ltd."];

  it("scores the same name apart from Ltd, case and punctuation highest", () => {
    expect(clientSimilarity("Acme", "ACME Ltd.")).toBe(3);
    expect(clientSimilarity("akij ceramics limited", "Akij Ceramics")).toBe(3);
  });

  it("catches typos, short forms and initials", () => {
    expect(clientSimilarity("Akij Ceramic", "Akij Ceramics")).toBe(2);
    expect(clientSimilarity("Akij Ceremics", "Akij Ceramics")).toBe(2);
    expect(clientSimilarity("Atlas Musuem", "Atlas Museum")).toBe(2);
    expect(clientSimilarity("Atlas Mueusm", "Atlas Museum")).toBe(0);
    expect(clientSimilarity("Glenrich Intl School", "Glenrich International School")).toBe(2);
    expect(clientSimilarity("Glenrich Intl. School", "Glenrich International School")).toBe(2);
    expect(clientSimilarity("DED", "Dubai Economic Department")).toBe(2);
    expect(clientSimilarity("Nortwind Rail", "Northwind Rail")).toBe(2);
  });

  it("catches one name inside the other", () => {
    expect(clientSimilarity("Akij", "Akij Ceramics")).toBe(1);
    expect(clientSimilarity("Glenrich School", "Glenrich International School")).toBe(1);
  });

  it("leaves different companies alone", () => {
    expect(clientSimilarity("Atlas Museum", "Atlas VR Tour")).toBe(0);
    expect(clientSimilarity("Northwind Rail", "Southwind Rail")).toBe(0);
    expect(clientSimilarity("Akij Foods", "Akij Ceramics")).toBe(0);
    expect(clientSimilarity("Ltd", "ACME Ltd.")).toBe(0);
    expect(clientSimilarity("", "Akij Ceramics")).toBe(0);
  });

  it("lists the closest first, never the exact same name, at most three", () => {
    expect(similarClientNames("Atlas", NAMES)).toEqual(["Atlas Museum", "Atlas VR Tour"]);
    expect(similarClientNames("Akij Ceramic", NAMES)).toEqual(["Akij Ceramics"]);
    expect(similarClientNames("akij ceramics", NAMES)).toEqual([]); // that's the client itself
    expect(similarClientNames("acme limited", NAMES)).toEqual(["ACME Ltd."]);
    expect(similarClientNames("Brand New Co", NAMES)).toEqual([]);
    expect(similarClientNames("A", ["Ab One", "Ab Two", "Ab Three", "Ab Four"])).toEqual([]);
    expect(similarClientNames("Abc", ["Abc One", "Abc Two", "Abc Three", "Abc Four"])).toHaveLength(3);
  });
});
