import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_HELP_TOPIC, canReadGuide, helpTopicFor, pageTopic, topicFromHref } from "./help-core";
import { guideHeadings, headingSlug, renderGuide, renderTopic } from "./help-guide";
import { subjectFromOldRole as asRole } from "@/lib/access-core";

const guide = readFileSync("docs/USER_GUIDE.md", "utf8");
const headings = guideHeadings(guide);
const slugs = headings.map((h) => h.slug);

/** Every page of the portal as a path, with "x" for each [param]. */
const pages = (readdirSync("app", { recursive: true }) as string[])
  .filter((f) => f.endsWith("page.tsx"))
  .map((f) => "/" + f.replace(/\/?page\.tsx$/, "").replace(/\[[^\]]+\]/g, "x"));

// No sidebar, so no "?"; and the guide itself.
const WITHOUT_TOPIC = ["/", "/login", "/change-password", "/retro/x", "/help"];

describe("the page to guide map", () => {
  it.each(pages.filter((p) => !WITHOUT_TOPIC.includes(p)))("%s has its own section, and the guide has it", (page) => {
    expect(pageTopic(page)).not.toBeNull();
    expect(slugs).toContain(pageTopic(page));
  });
  it("finds the pages", () => expect(pages.length).toBeGreaterThan(40));
  it("tells pages under the same path apart", () => {
    expect(helpTopicFor("/projects/abc/risks")).toBe("risk-register");
    expect(helpTopicFor("/projects/abc/change-requests")).toBe("change-request-log");
    expect(helpTopicFor("/projects/abc/checklist/qms")).toBe("qms-audit");
    expect(helpTopicFor("/projects/abc/checklist/pm")).toBe("7-checklists");
    expect(helpTopicFor("/presales/dashboard")).toBe("presales-dashboard");
    expect(helpTopicFor("/presales/abc/activity")).toBe("18-presales-pipeline");
    expect(helpTopicFor("/my-work/")).toBe("21-my-work");
  });
  it("falls back to a section that exists", () => {
    expect(helpTopicFor("/something-new")).toBe(DEFAULT_HELP_TOPIC);
    expect(slugs).toContain(DEFAULT_HELP_TOPIC);
  });
});

describe("who gets the guide", () => {
  it("is BS23 staff, not clients or guests", () => {
    expect((["ADMIN", "TPM", "PROGRAM_MANAGER", "PM", "TEAM_MEMBER"] as const).map((r) => asRole(r)).every(canReadGuide)).toBe(true);
    expect(canReadGuide(asRole("CLIENT"))).toBe(false);
    expect(canReadGuide(asRole("LIMITED"))).toBe(false);
  });
});

describe("the guide", () => {
  it("has no two headings with the same anchor", () => expect(new Set(slugs).size).toBe(slugs.length));
  it("numbers its sections in order", () => {
    const numbers = headings.filter((h) => h.level === 2).map((h) => h.number);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
  it("has a table of contents whose links all work", () => {
    const links = Array.from(guide.matchAll(/\]\(#([^)]+)\)/g), (m) => m[1]);
    expect(links.length).toBeGreaterThan(30);
    expect(links.filter((l) => !slugs.includes(l))).toEqual([]);
  });
  it("only refers to sections (§) that exist", () => {
    const html = renderGuide(guide);
    expect(html).not.toContain("§");
    const targets = Array.from(html.matchAll(/href="\/help#([^"]+)"/g), (m) => m[1]);
    expect(targets.length).toBeGreaterThan(30);
    expect(targets.filter((t) => !slugs.includes(t))).toEqual([]);
  });
  it("gives every heading its anchor on the full page", () => {
    const html = renderGuide(guide);
    expect(slugs.filter((s) => !html.includes(`id="${s}"`))).toEqual([]);
  });
});

describe("renderTopic", () => {
  const md = "# Guide\n\n## Table of Contents\n\n1. [One](#1-one)\n\n## 1. One\n\nSee §2 & `x<y`.\n\n### Part A\n\nIn A.\n\n### Part B\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n## 2. Two & more\n\n<script>alert(1)</script>\n\n§9 is nowhere.\n";
  it("gives a section with the parts under it, without its own heading", () => {
    const t = renderTopic(md, "1-one")!;
    expect(t).toMatchObject({ title: "1. One", parent: null });
    expect(t.html).toContain('<a href="/help#2-two--more">Two &amp; more</a>');
    expect(t.html).toContain("Part A");
    expect(t.html).toContain("Part B");
    expect(t.html).not.toContain("1. One");
    expect(t.html).not.toContain("nowhere");
  });
  it("gives one part, and the section it's in", () => {
    const t = renderTopic(md, "part-b")!;
    expect(t.parent).toEqual({ topic: "1-one", title: "1. One" });
    expect(t.html).toContain('<div class="guide-table"><table>');
    expect(t.html).not.toContain("In A");
  });
  it("shows HTML in the guide as text", () => {
    const { html } = renderTopic(md, "2-two--more")!;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
  it("leaves out the table of contents, and says when there's no such section", () => {
    expect(renderTopic(md, "table-of-contents")).toBeNull();
    expect(renderTopic(md, "")).toBeNull();
    expect(renderGuide(md)).not.toContain("Table of Contents");
  });
});

describe("links", () => {
  it("makes the same anchors as GitHub", () => {
    expect(headingSlug("6. Inside a project — Dashboard")).toBe("6-inside-a-project--dashboard");
    expect(headingSlug('25. Quick answers to "why can\'t I see X?"')).toBe("25-quick-answers-to-why-cant-i-see-x");
  });
  it("tells guide links from others", () => {
    expect(topicFromHref("/help#21-my-work")).toBe("21-my-work");
    expect(topicFromHref("https://example.com/help#x")).toBeNull();
    expect(topicFromHref(null)).toBeNull();
  });
});
