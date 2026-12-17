import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  ACCOUNT_LIMIT,
  ADDRESS_LIMIT,
  FIRST_PAUSE_SECONDS,
  LONGEST_PAUSE_SECONDS,
  accountKey,
  addressKey,
  clientAddress,
  trustedProxyHops,
  type LoginLimit,
} from "@/lib/login-limit-core";
import { loginPausedError } from "@/lib/login-message";

type Counted = { failures: number; lockedUntil: Date | null };

// Prisma columns are UTC without a time zone; a bare Date would be converted
// to the database session's zone.
const utc = (d: Date) => Prisma.sql`(${d.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

/**
 * Counts an attempt before the password is checked, in one statement, so
 * guesses sent at the same time can't all slip in under the limit. Returns
 * null when the key is paused (that attempt isn't counted, so retrying early
 * doesn't make the pause longer).
 */
async function countAttempt(key: string, limit: LoginLimit, now: Date): Promise<Counted | null> {
  const over = Prisma.sql`a."failures" + 1 - ${limit.allowed}::int`;
  const pauseEnds = Prisma.sql`${utc(now)} + LEAST(${FIRST_PAUSE_SECONDS}::int * power(2, LEAST(${over}, 10)), ${LONGEST_PAUSE_SECONDS}::int) * interval '1 second'`;
  const window = Prisma.sql`${limit.windowSeconds}::int * interval '1 second'`;
  const rows = await prisma.$queryRaw<Counted[]>`
    INSERT INTO "LoginAttempt" AS a ("key", "failures", "resetAt")
    VALUES (${key}, 1, ${utc(now)} + ${window})
    ON CONFLICT ("key") DO UPDATE SET
      "failures" = CASE WHEN a."resetAt" <= ${utc(now)} THEN 1 ELSE a."failures" + 1 END,
      "lockedUntil" = CASE WHEN a."resetAt" > ${utc(now)} AND ${over} >= 0 THEN ${pauseEnds} END,
      "resetAt" = CASE
        WHEN a."resetAt" <= ${utc(now)} THEN ${utc(now)} + ${window}
        WHEN ${over} >= 0 THEN ${pauseEnds} + ${window}
        ELSE a."resetAt" END
    WHERE a."lockedUntil" IS NULL OR a."lockedUntil" <= ${utc(now)}
    RETURNING "failures", "lockedUntil"`;
  return rows[0] ?? null;
}

/** Takes back an attempt that turned out not to be a wrong password, and the pause it may have started. */
async function uncountAttempt(key: string): Promise<void> {
  await prisma.$executeRaw`UPDATE "LoginAttempt" SET "failures" = GREATEST("failures" - 1, 0), "lockedUntil" = NULL WHERE "key" = ${key}`;
}

async function pausedUntil(key: string, now: Date): Promise<Date> {
  const row = await prisma.loginAttempt.findUnique({ where: { key }, select: { lockedUntil: true } });
  return row?.lockedUntil ?? now;
}

/** Lets someone sign in again straight away, after a Super Admin resets their password. */
export async function clearLoginPause(email: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { key: accountKey(email) } });
}

export type LoginAttemptResult = {
  succeeded: () => Promise<void>;
  failed: (user: { id: string; email: string } | null) => Promise<void>;
};

/**
 * Starts a password sign-in. Throws loginPausedError when the account or the
 * client's address has had too many wrong passwords; otherwise the caller
 * checks the password and reports the result. The same for emails without an
 * account, so it doesn't reveal which exist.
 *
 * If the counters can't be read or written, sign-in carries on without a limit
 * (and logs it) rather than shutting everyone out.
 */
export async function startLoginAttempt(email: string, forwardedFor: unknown, now: Date = new Date()): Promise<LoginAttemptResult> {
  const address = clientAddress(forwardedFor, trustedProxyHops(process.env.TRUSTED_PROXY_HOPS));
  const byAccount = accountKey(email);
  const byAddress = address ? addressKey(address) : null;

  let paused: Date | null = null;
  let account: Counted | null = null;
  let addressCount: Counted | null = null;
  try {
    if (byAddress) {
      addressCount = await countAttempt(byAddress, ADDRESS_LIMIT, now);
      if (!addressCount) paused = await pausedUntil(byAddress, now);
    }
    if (!paused) {
      account = await countAttempt(byAccount, ACCOUNT_LIMIT, now);
      if (!account) {
        paused = await pausedUntil(byAccount, now);
        if (byAddress) await uncountAttempt(byAddress);
      }
    }
  } catch (err) {
    console.error("Sign-in limit is not working; signing in without it.", err);
  }
  if (paused) throw loginPausedError(paused, now);

  const quietly = async (work: () => Promise<unknown>) => {
    try {
      await work();
    } catch (err) {
      console.error("Couldn't update the sign-in limit.", err);
    }
  };

  return {
    succeeded: () =>
      quietly(async () => {
        await clearLoginPause(email);
        if (byAddress && addressCount) await uncountAttempt(byAddress);
      }),
    failed: (user) =>
      quietly(async () => {
        await prisma.loginAttempt.deleteMany({ where: { resetAt: { lt: now } } });
        if (account?.lockedUntil && user) {
          await auditPause(`Paused sign-in for ${user.email} until ${account.lockedUntil.toISOString()} after ${account.failures} wrong passwords${address ? ` (last from ${address})` : ""}`, user.id);
        }
        if (addressCount?.lockedUntil) {
          await auditPause(`Paused sign-in from ${address} until ${addressCount.lockedUntil.toISOString()} after ${addressCount.failures} wrong passwords`, null);
        }
      }),
  };
}

async function auditPause(summary: string, userId: string | null): Promise<void> {
  // Loaded here, not at the top: lib/rbac imports lib/auth, which imports this file.
  const [{ writeAudit }, { getSystemActor }] = await Promise.all([import("@/lib/rbac"), import("@/lib/system-actor")]);
  await writeAudit({ actor: await getSystemActor(), action: "sign_in_paused", entityType: "User", entityId: userId, summary });
}
