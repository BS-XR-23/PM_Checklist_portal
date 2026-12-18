// Pure part of the portal settings (lib/app-settings.ts): keys, defaults and
// validation, with no database, so the rules can be unit-tested and shared
// with the admin form.

/** Taka per US dollar. Used to add up presales deals entered in either currency. */
export const USD_TO_BDT_RATE_KEY = "fx.usdToBdt";
export const DEFAULT_USD_TO_BDT_RATE = 122;

// Wide enough for any realistic taka rate, narrow enough to catch the rate
// typed the wrong way round (0.0082) or with an extra digit (1220).
export const USD_TO_BDT_RATE_MIN = 50;
export const USD_TO_BDT_RATE_MAX = 500;

export type RateParse = { ok: true; rate: number } | { ok: false; error: string };

/** Reads the rate typed on the admin form: a plain number, at most 2 decimals. */
export function parseUsdToBdtRate(input: unknown): RateParse {
  const text = typeof input === "string" ? input.trim().replace(/,/g, "") : typeof input === "number" ? String(input) : "";
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: "Enter the rate as a number, with at most 2 decimals (for example 122 or 121.50)." };
  }
  const rate = Number(text);
  if (rate < USD_TO_BDT_RATE_MIN || rate > USD_TO_BDT_RATE_MAX) {
    return { ok: false, error: `The rate must be between ${USD_TO_BDT_RATE_MIN} and ${USD_TO_BDT_RATE_MAX} taka per dollar.` };
  }
  return { ok: true, rate };
}

/**
 * The stored value if it is still a valid rate, else the default. A row
 * edited by hand into something odd must not break every presales page.
 */
export function usdToBdtRateFrom(stored: unknown): number {
  if (typeof stored !== "number") return DEFAULT_USD_TO_BDT_RATE;
  const parsed = parseUsdToBdtRate(stored);
  return parsed.ok ? parsed.rate : DEFAULT_USD_TO_BDT_RATE;
}
