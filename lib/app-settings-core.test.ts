import { describe, expect, it } from "vitest";
import { DEFAULT_USD_TO_BDT_RATE, parseUsdToBdtRate, usdToBdtRateFrom } from "./app-settings-core";

describe("parseUsdToBdtRate", () => {
  it("accepts whole numbers and up to 2 decimals, ignoring spaces and commas", () => {
    expect(parseUsdToBdtRate("122")).toEqual({ ok: true, rate: 122 });
    expect(parseUsdToBdtRate(" 121.5 ")).toEqual({ ok: true, rate: 121.5 });
    expect(parseUsdToBdtRate("119.75")).toEqual({ ok: true, rate: 119.75 });
    expect(parseUsdToBdtRate(118)).toEqual({ ok: true, rate: 118 });
  });

  it("refuses text, blanks, negatives, exponents and more than 2 decimals", () => {
    for (const bad of ["", "abc", "-122", "1e2", "122.123", "12 2", "122.", ".5", null, undefined, {}]) {
      expect(parseUsdToBdtRate(bad).ok).toBe(false);
    }
  });

  it("refuses a rate typed the wrong way round or with an extra digit", () => {
    expect(parseUsdToBdtRate("0.0082").ok).toBe(false);
    expect(parseUsdToBdtRate("1220").ok).toBe(false);
    expect(parseUsdToBdtRate("49.99").ok).toBe(false);
    expect(parseUsdToBdtRate("50").ok).toBe(true);
    expect(parseUsdToBdtRate("500").ok).toBe(true);
  });
});

describe("usdToBdtRateFrom", () => {
  it("uses a valid stored rate", () => {
    expect(usdToBdtRateFrom(118.5)).toBe(118.5);
  });

  it("falls back to the default when nothing or something odd is stored", () => {
    for (const odd of [undefined, null, "118", 0, -5, 5000, { rate: 118 }]) {
      expect(usdToBdtRateFrom(odd)).toBe(DEFAULT_USD_TO_BDT_RATE);
    }
  });
});
