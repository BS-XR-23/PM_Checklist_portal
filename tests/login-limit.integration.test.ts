// The sign-in limit on a real database, through the same authorize() NextAuth
// calls: pausing, doubling, resetting, the per-address count, and many
// guesses at once.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";

vi.mock("server-only", () => ({}));

import { authOptions } from "@/lib/auth";
import { startLoginAttempt } from "@/lib/login-limit";
import { accountKey, ACCOUNT_LIMIT, ADDRESS_LIMIT } from "@/lib/login-limit-core";

const stamp = Date.now();
const email = `test-login-${stamp}@example.test`;
const inactive = `test-login-off-${stamp}@example.test`;
const ip = "203.0.113.77";
const keys = [email, inactive, `nobody-${stamp}@example.test`].map(accountKey).concat(`ip:${ip}`);

type Authorize = (c: Record<string, string>, req: { headers: Record<string, string> }) => Promise<{ id: string } | null>;
const authorize = (authOptions.providers[0] as unknown as { options: { authorize: Authorize } }).options.authorize;
const signIn = (password: string, as = email, from = ip) => authorize({ email: as, password }, { headers: { "x-forwarded-for": from } });

const T0 = new Date("2026-12-17T10:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);
const missAt = async (seconds: number, as = email, from: string | undefined = undefined) => (await startLoginAttempt(as, from, at(seconds))).failed(null);

describe("sign-in limit", () => {
  let userId: string;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash("right-password", 4);
    userId = (await prisma.user.create({ data: { email, name: "[TEST] Login", passwordHash, role: "LIMITED" } })).id;
    await prisma.user.create({ data: { email: inactive, name: "[TEST] Login off", passwordHash, role: "LIMITED", isActive: false } });
  });
  beforeEach(async () => {
    await prisma.loginAttempt.deleteMany({ where: { key: { in: keys } } });
    await prisma.auditLog.deleteMany({ where: { action: "sign_in_paused", OR: [{ entityId: userId }, { summary: { contains: ip } }] } });
  });
  afterAll(async () => {
    await prisma.loginAttempt.deleteMany({ where: { key: { in: keys } } });
    await prisma.auditLog.deleteMany({ where: { action: "sign_in_paused", OR: [{ entityId: userId }, { summary: { contains: ip } }] } });
    await prisma.user.deleteMany({ where: { email: { in: [email, inactive] } } });
  });

  it("pauses after 5 wrong passwords, refuses the right one meanwhile, and logs it once", async () => {
    for (let i = 0; i < ACCOUNT_LIMIT.allowed; i++) expect(await signIn("wrong")).toBeNull();
    await expect(signIn("right-password")).rejects.toThrow(/^login-paused:\d+$/);
    await expect(signIn("wrong")).rejects.toThrow(/^login-paused:/);
    const logs = await prisma.auditLog.findMany({ where: { action: "sign_in_paused", entityId: userId } });
    expect(logs).toHaveLength(1);
    expect(logs[0].summary).toContain("after 5 wrong passwords");
  });

  it("starts the count again after a correct password", async () => {
    for (let i = 0; i < 4; i++) await signIn("wrong");
    expect(await signIn("right-password")).toMatchObject({ id: userId });
    for (let i = 0; i < 4; i++) expect(await signIn("wrong")).toBeNull();
    expect(await signIn("right-password")).toMatchObject({ id: userId });
  });

  it("treats unknown and deactivated accounts the same", async () => {
    for (const [as, password] of [[`nobody-${stamp}@example.test`, "x"], [inactive, "right-password"]]) {
      for (let i = 0; i < 5; i++) expect(await signIn(password, as)).toBeNull();
      await expect(signIn(password, as)).rejects.toThrow(/^login-paused:/);
    }
  });

  it("checks no more than 5 passwords when 40 arrive at once", async () => {
    const compare = vi.spyOn(bcrypt, "compare");
    const results = await Promise.allSettled(Array.from({ length: 40 }, () => signIn("wrong")));
    expect(compare).toHaveBeenCalledTimes(5);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(35);
    compare.mockRestore();
  });

  it("doubles each pause up to 15 minutes, and early retries don't extend it", async () => {
    for (let i = 0; i < 5; i++) await missAt(0);
    let t = 0;
    for (const pause of [60, 120, 240, 480, 900, 900]) {
      await expect(missAt(t + pause - 1)).rejects.toThrow("login-paused:1");
      t += pause;
      await missAt(t); // allowed the moment the pause ends, and wrong again
    }
  });

  it("forgets old misses after an hour", async () => {
    for (let i = 0; i < 4; i++) await missAt(0);
    for (let i = 0; i < 4; i++) await missAt(3600);
    await missAt(3601);
    await expect(missAt(3602)).rejects.toThrow("login-paused:59");
  });

  it("limits one address across many accounts, without counting correct sign-ins", async () => {
    const n = ADDRESS_LIMIT.allowed;
    const many = Array.from({ length: n }, (_, i) => `spray-${i}-${stamp}@example.test`);
    for (const as of many.slice(0, n - 1)) await missAt(0, as, ip);
    for (let i = 0; i < 3; i++) await (await startLoginAttempt(email, ip, at(1))).succeeded();
    await missAt(2, many[n - 1], ip);
    await expect(startLoginAttempt(email, ip, at(3))).rejects.toThrow("login-paused:59");
    await expect(startLoginAttempt(email, "198.51.100.9", at(3))).resolves.toBeTruthy(); // another address is fine
    await prisma.loginAttempt.deleteMany({ where: { key: { in: [...many.map(accountKey), "ip:198.51.100.9"] } } });
  });

  it("still signs people in when the counters are unavailable", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = vi.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("no table"));
    expect(await signIn("right-password")).toMatchObject({ id: userId });
    expect(await signIn("wrong")).toBeNull();
    expect(log).toHaveBeenCalled();
    broken.mockRestore();
    log.mockRestore();
  });
});
