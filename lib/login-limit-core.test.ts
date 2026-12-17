import { describe, it, expect } from "vitest";
import { accountKey, clientAddress, trustedProxyHops } from "./login-limit-core";
import { loginErrorText, loginPausedError } from "./login-message";

describe("clientAddress", () => {
  it("takes the entry our proxy added, not the ones a client can make up", () => {
    expect(clientAddress("203.0.113.7", 1)).toBe("203.0.113.7");
    expect(clientAddress("1.1.1.1, 8.8.8.8, 203.0.113.7", 1)).toBe("203.0.113.7");
    expect(clientAddress("1.1.1.1, 203.0.113.7, 198.51.100.2", 2)).toBe("203.0.113.7");
  });
  it("gives up when there is nothing to trust", () => {
    expect(clientAddress("203.0.113.7", 0)).toBeNull();
    expect(clientAddress("203.0.113.7", 2)).toBeNull();
    expect(clientAddress(undefined, 1)).toBeNull();
    expect(clientAddress("unknown", 1)).toBeNull();
    expect(clientAddress("", 1)).toBeNull();
  });
  it("skips loopback and private addresses, which can be the proxy or Docker", () => {
    for (const ip of ["127.0.0.1", "::1", "::", "::ffff:127.0.0.1", "10.1.2.3", "172.18.0.1", "192.168.1.5", "fd00::1", "fe80::1"]) {
      expect(clientAddress(ip, 1), ip).toBeNull();
    }
    expect(clientAddress("172.32.0.1", 1)).toBe("172.32.0.1");
  });
  it("drops ports and the IPv4-in-IPv6 prefix", () => {
    expect(clientAddress("203.0.113.7:5123", 1)).toBe("203.0.113.7");
    expect(clientAddress("::ffff:203.0.113.7", 1)).toBe("203.0.113.7");
    expect(clientAddress("[2001:db8::1]:443", 1)).toBe("2001:db8:0:0::/64");
  });
  it("counts an IPv6 customer's whole /64 as one", () => {
    expect(clientAddress("2001:db8:1:2:aaaa::1", 1)).toBe("2001:db8:1:2::/64");
    expect(clientAddress("2001:db8:1:2:3:4:5:6", 1)).toBe("2001:db8:1:2::/64");
    expect(clientAddress("2001:db8:1:3::1", 1)).toBe("2001:db8:1:3::/64");
  });
});

describe("trustedProxyHops", () => {
  it("defaults to one proxy", () => {
    expect([undefined, "", "x", "-1", "0", "2"].map(trustedProxyHops)).toEqual([1, 1, 1, 1, 0, 2]);
  });
});

describe("accountKey", () => {
  it("is the same for the same account and doesn't contain what was typed", () => {
    expect(accountKey(" PM@bs23.com ")).toBe(accountKey("pm@bs23.com"));
    expect(accountKey("pm@bs23.com")).not.toContain("pm@");
    expect(accountKey("x".repeat(100_000))).toHaveLength(accountKey("a").length);
  });
});

describe("login messages", () => {
  const now = new Date("2026-12-17T10:00:00Z");
  const text = (seconds: number) => loginErrorText(loginPausedError(new Date(now.getTime() + seconds * 1000), now).message);
  it("says how long to wait, rounded up", () => {
    expect(text(60)).toBe("Too many wrong passwords. Try again in 1 minute.");
    expect(text(61)).toBe("Too many wrong passwords. Try again in 2 minutes.");
    expect(text(-5)).toBe("Too many wrong passwords. Try again in 1 minute.");
  });
  it("keeps the plain message for a wrong password", () => {
    expect(loginErrorText("CredentialsSignin")).toBe("Incorrect email or password.");
  });
});
