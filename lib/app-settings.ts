import React from "react";
import { prisma } from "@/lib/prisma";
import { USD_TO_BDT_RATE_KEY, usdToBdtRateFrom } from "@/lib/app-settings-core";

export * from "@/lib/app-settings-core";

// Same fallback as lib/rbac.ts: React's cache() dedupes within one request
// under Next, and is an identity wrapper under Vitest.
function cache<T extends (...args: never[]) => unknown>(fn: T): T {
  const reactCache = (React as { cache?: (fn: T) => T }).cache;
  return reactCache ? reactCache(fn) : fn;
}

/** Taka per US dollar, as set on Admin → Portal settings (122 until someone changes it). */
export const getUsdToBdtRate = cache(async (): Promise<number> => {
  const row = await prisma.appSetting.findUnique({ where: { key: USD_TO_BDT_RATE_KEY }, select: { value: true } });
  return usdToBdtRateFrom(row?.value);
});
