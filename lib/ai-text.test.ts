import { describe, expect, it } from "vitest";
import { factNumbers, numbersIn, sentenceKey, toSentences } from "./ai-text";

describe("numbersIn", () => {
  it("reads numbers on their own, not inside codes", () => {
    expect(numbersIn("D2 and U3 failed on 3G; 2 cases, 66.7% and 1,200 hours, SPI 0.85.")).toEqual([2, 66.7, 1200, 0.85]);
  });
});

describe("factNumbers", () => {
  const known = factNumbers("SPI 0.63, PV 40.0, 12 tasks, pass rate 66.7%");
  it("accepts the facts' numbers, rounded, and ratios as percentages", () => {
    for (const n of [0.63, 40, 12, 66.7, 67, 63]) expect(known(n)).toBe(true);
  });
  it("rejects anything else, including a near miss on a whole number", () => {
    for (const n of [0.7, 13, 11, 50, 37]) expect(known(n)).toBe(false);
  });
});

describe("toSentences", () => {
  it("strips markdown, bullets and a label, and keeps decimals whole", () => {
    expect(toSentences("## Note\n**Summary:** SPI is 0.85. Release 2.0 is late!\n- 1. Retest it", /^summary\s*:\s*/i)).toEqual([
      "SPI is 0.85.",
      "Release 2.0 is late!",
      "Retest it",
    ]);
  });
  it("folds punctuation for repeat checks", () => {
    expect(sentenceKey("SPI is 0.85!")).toBe(sentenceKey("spi is 0 85"));
  });
});
