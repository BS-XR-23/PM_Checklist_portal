import { describe, it, expect } from "vitest";
import { buildCalendar, icsEscape, icsFold } from "./ics";

describe("icsEscape", () => {
  it("escapes the RFC 5545 special characters", () => {
    expect(icsEscape("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
});

describe("icsFold", () => {
  it("leaves short lines alone", () => {
    expect(icsFold("SUMMARY:short")).toBe("SUMMARY:short");
  });
  it("folds long lines at 75 octets with a leading space", () => {
    const folded = icsFold(`SUMMARY:${"x".repeat(200)}`);
    const parts = folded.split("\r\n");
    expect(parts[0].length).toBe(75);
    expect(parts.slice(1).every((p) => p.startsWith(" ") && Buffer.byteLength(p) <= 75)).toBe(true);
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${"x".repeat(200)}`);
  });
  it("never splits a multi-byte character", () => {
    const folded = icsFold(`SUMMARY:${"প্রকল্প".repeat(20)}`);
    expect(folded.replace(/\r\n /g, "")).toBe(`SUMMARY:${"প্রকল্প".repeat(20)}`);
    for (const p of folded.split("\r\n")) expect(Buffer.byteLength(p)).toBeLessThanOrEqual(75);
  });
});

describe("buildCalendar", () => {
  const ics = buildCalendar(
    "PM Portal — Nahid",
    [{ uid: "checklist-1@pm-portal", date: new Date(2026, 11, 31), summary: "[DED] Kickoff, with client", url: "https://pm.example/projects/1" }],
    new Date(Date.UTC(2026, 11, 8, 6, 0, 0))
  );
  it("writes an all-day event ending the next day", () => {
    expect(ics).toContain("DTSTART;VALUE=DATE:20261231\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20270101\r\n");
    expect(ics).toContain("DTSTAMP:20261208T060000Z\r\n");
    expect(ics).toContain("SUMMARY:[DED] Kickoff\\, with client\r\n");
  });
  it("uses CRLF line endings throughout", () => {
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics.replace(/\r\n/g, "").includes("\n")).toBe(false);
  });
});
