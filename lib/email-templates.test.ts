import { describe, it, expect } from "vitest";
import { alertEmail, digestEmail, escapeHtml } from "./email-templates";

describe("escapeHtml", () => {
  it("escapes markup", () => {
    expect(escapeHtml(`<a href="x">Tom & 'Jerry'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;");
  });
});

describe("digestEmail", () => {
  const entries = [
    { band: "OVERDUE" as const, contextLabel: "Omnizia", itemText: "Prepare the <PMP>", context: "Planning", plannedDate: new Date(2026, 0, 5), href: "/projects/p1/checklist/pm" },
    { band: "DUE_SOON" as const, contextLabel: "DED", itemText: "Kickoff", context: "Kickoff", plannedDate: new Date(2026, 0, 9), href: "/projects/p2/checklist/pm" },
  ];
  const mail = digestEmail({ name: "Moshiuzzaman Nahid", entries, baseUrl: "https://pm.example", today: new Date(2026, 0, 6) });

  it("counts both bands in the subject", () => {
    expect(mail.subject).toBe("PM Portal: 1 overdue, 1 due this week");
  });
  it("links each item with an absolute URL and escapes its text", () => {
    expect(mail.html).toContain('href="https://pm.example/projects/p1/checklist/pm"');
    expect(mail.html).toContain("Prepare the &lt;PMP&gt;");
    expect(mail.html).not.toContain("<PMP>");
    expect(mail.html).toContain("Good morning, Moshiuzzaman");
  });
  it("has a plain-text version with links and the opt-out", () => {
    expect(mail.text).toContain("https://pm.example/projects/p2/checklist/pm");
    expect(mail.text).toContain("https://pm.example/settings");
  });
});

describe("alertEmail", () => {
  it("falls back to the Alerts page without a link", () => {
    const mail = alertEmail({ title: "High risk opened", body: "Vendor delay", baseUrl: "https://pm.example" });
    expect(mail.subject).toBe("PM Portal alert: High risk opened");
    expect(mail.html).toContain("https://pm.example/alerts");
    expect(mail.text).toContain("Vendor delay");
  });
});
