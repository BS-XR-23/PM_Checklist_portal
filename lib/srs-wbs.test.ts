import { describe, expect, it } from "vitest";
import PizZip from "pizzip";
import {
  applySizeDays,
  buildDraft,
  draftTaskTitle,
  draftTotals,
  extractionMessages,
  featureCoverage,
  isBoilerplate,
  moduleLevel,
  numberDraft,
  parseDocx,
  parseExtraction,
  parseText,
  splitSections,
  type SrsBlock,
} from "./srs-wbs";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (text: string, style?: string) =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const cell = (text: string) => `<w:tc><w:tcPr/>${p(text)}</w:tc>`;

function makeDocx(bodyXml: string, stylesXml: string): Uint8Array {
  const zip = new PizZip();
  zip.file("word/document.xml", `<?xml version="1.0"?><w:document ${W}><w:body>${bodyXml}<w:sectPr/></w:body></w:document>`);
  zip.file("word/styles.xml", `<?xml version="1.0"?><w:styles ${W}>${stylesXml}</w:styles>`);
  return zip.generate({ type: "uint8array" });
}

const STYLES = [
  '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>',
  '<w:style w:type="paragraph" w:styleId="H1x"><w:name w:val="heading 1"/></w:style>',
  '<w:style w:type="paragraph" w:styleId="MyHead"><w:name w:val="Custom Head"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>',
].join("");

describe("parseDocx", () => {
  it("reads headings from style names and outline levels, text, and table rows", () => {
    const body = [
      p("Clinic Booking SRS", "Title"),
      p("1. Introduction", "H1x"),
      p("This document describes the system &amp; its users."),
      p("2. Functional requirements", "H1x"),
      p("2.1 Appointments", "MyHead"),
      p("Patients book a slot."),
      `<w:tbl><w:tr>${cell("FR-01")}${cell("Book a slot")}</w:tr><w:tr>${cell("FR-02")}${cell("")}</w:tr></w:tbl>`,
      "<w:p/>",
    ].join("");
    const blocks = parseDocx(makeDocx(body, STYLES));
    expect(blocks).toEqual([
      { kind: "text", text: "Clinic Booking SRS" },
      { kind: "heading", level: 1, text: "1. Introduction" },
      { kind: "text", text: "This document describes the system & its users." },
      { kind: "heading", level: 1, text: "2. Functional requirements" },
      { kind: "heading", level: 2, text: "2.1 Appointments" },
      { kind: "text", text: "Patients book a slot." },
      { kind: "text", text: "FR-01 | Book a slot" },
      { kind: "text", text: "FR-02" },
    ]);
  });

  it("refuses a file that isn't a .docx", () => {
    const zip = new PizZip();
    zip.file("hello.txt", "hi");
    expect(() => parseDocx(zip.generate({ type: "uint8array" }))).toThrow(/Word/);
  });
});

describe("parseText", () => {
  it("takes # lines and short numbered lines as headings", () => {
    expect(
      parseText("# Booking SRS\n\n3.2 User Management\n- Admins can add users.\n1. Users log in with email.\n## Reports ##")
    ).toEqual([
      { kind: "heading", level: 1, text: "Booking SRS" },
      { kind: "heading", level: 2, text: "3.2 User Management" },
      { kind: "text", text: "Admins can add users." },
      { kind: "text", text: "1. Users log in with email." },
      { kind: "heading", level: 2, text: "Reports" },
    ]);
  });
});

describe("sections", () => {
  const blocks: SrsBlock[] = [
    { kind: "heading", level: 1, text: "Clinic Booking SRS" },
    { kind: "text", text: "Intro text before any section." },
    { kind: "heading", level: 2, text: "1. Introduction" },
    { kind: "text", text: "Purpose of the doc." },
    { kind: "heading", level: 2, text: "2. Appointments" },
    { kind: "heading", level: 3, text: "2.1 Booking" },
    { kind: "text", text: "Patients book." },
    { kind: "heading", level: 3, text: "2.2 Reminders" },
    { kind: "text", text: "SMS reminders." },
    { kind: "heading", level: 2, text: "3. Billing" },
    { kind: "text", text: "Invoices." },
  ];

  it("uses the shallowest repeated heading level as modules", () => {
    expect(moduleLevel(blocks)).toBe(2);
  });

  it("makes one section per heading with text, with its module, and leaves boilerplate unticked", () => {
    const s = splitSections(blocks);
    expect(s.map((x) => [x.title, x.module, x.include])).toEqual([
      ["Clinic Booking SRS", "Clinic Booking SRS", true],
      ["Introduction", "Introduction", false],
      ["Booking", "Appointments", true],
      ["Reminders", "Appointments", true],
      ["Billing", "Billing", true],
    ]);
    expect(s[2].path).toEqual(["Clinic Booking SRS", "Appointments", "Booking"]);
  });

  it("cuts a long section into parts at paragraph ends", () => {
    const long: SrsBlock[] = [{ kind: "heading", level: 1, text: "Big" }, ...Array.from({ length: 5 }, (_, i) => ({ kind: "text" as const, text: `${i}`.repeat(40) }))];
    const s = splitSections(long, 100);
    expect(s.map((x) => x.title)).toEqual(["Big (part 1 of 3)", "Big (part 2 of 3)", "Big (part 3 of 3)"]);
    expect(s.every((x) => x.text.length <= 100)).toBe(true);
  });

  it("knows boilerplate titles", () => {
    expect(isBoilerplate("1.3 Definitions, Acronyms and Abbreviations")).toBe(true);
    expect(isBoilerplate("Revision History")).toBe(true);
    expect(isBoilerplate("4.2 Patient registration")).toBe(false);
  });

  it("builds the prompt from the section path and text", () => {
    const m = extractionMessages({ path: ["Appointments", "Booking"], text: "Patients book." });
    expect(m[0].role).toBe("system");
    expect(m[1].content).toBe("Section: Appointments > Booking\n\nPatients book.");
  });
});

describe("parseExtraction", () => {
  it("tidies the model's answer", () => {
    const answer = 'Sure! {"features":[{"name":" 1. Booking. ","items":[{"name":"- Book a slot.","size":"s"},{"name":"book a slot","size":"L"},"Cancel booking",{"name":"Pay","size":"XL"}]},{"name":"Appointments > Reminders","items":[]},{"name":"  ","items":[]}]}';
    expect(parseExtraction(answer)).toEqual([
      {
        name: "Booking",
        items: [
          { name: "Book a slot", size: "S" },
          { name: "Cancel booking", size: "M" },
          { name: "Pay", size: "M" },
        ],
      },
      { name: "Reminders", items: [{ name: "Reminders", size: "M" }] },
    ]);
  });

  it("throws on an answer that isn't the JSON asked for", () => {
    expect(() => parseExtraction("I can't help")).toThrow();
    expect(() => parseExtraction('{"items":[]}')).toThrow();
  });
});

describe("draft WBS", () => {
  const results = [
    { section: { module: "Appointments", title: "Booking (part 1 of 2)" }, features: [{ name: "Booking", items: [{ name: "Book a slot", size: "S" as const }, { name: "Cancel", size: "M" as const }] }] },
    { section: { module: "Appointments", title: "Booking (part 2 of 2)" }, features: [{ name: "booking", items: [{ name: "Cancel", size: "M" as const }, { name: "Reschedule", size: "L" as const }] }] },
    { section: { module: "Billing", title: "Billing" }, features: [{ name: "Invoices", items: [{ name: "Invoices", size: "M" as const }] }] },
  ];

  it("merges same-named features, drops repeated items and numbers the rows", () => {
    const rows = buildDraft(results);
    expect(rows.map((r) => [r.wbsNumber, r.module, r.feature, r.item, r.mandays])).toEqual([
      ["1.1.1", "Appointments", "Booking", "Book a slot", 1],
      ["1.1.2", "Appointments", "Booking", "Cancel", 3],
      ["1.1.3", "Appointments", "Booking", "Reschedule", 6],
      ["2.1.1", "Billing", "Invoices", "Invoices", 3],
    ]);
    expect(draftTaskTitle(rows[0])).toBe("Booking: Book a slot");
    expect(draftTaskTitle(rows[3])).toBe("Invoices");
    expect(draftTotals(rows)).toEqual({ items: 4, features: 2, modules: 2, mandays: 13 });
  });

  it("renumbers without excluded rows and keeps typed mandays when the size table changes", () => {
    let rows = buildDraft(results);
    rows[0] = { ...rows[0], include: false };
    rows[1] = { ...rows[1], mandays: 2.5, daysEdited: true };
    rows = numberDraft(rows);
    expect(rows.map((r) => r.wbsNumber)).toEqual(["", "1.1.1", "1.1.2", "2.1.1"]);
    rows = applySizeDays(rows, { S: 2, M: 4, L: 8 });
    expect(rows.map((r) => r.mandays)).toEqual([2, 2.5, 8, 4]);
    expect(draftTotals(rows)).toEqual({ items: 3, features: 2, modules: 2, mandays: 14.5 });
  });
});

describe("featureCoverage", () => {
  it("counts real titles that a draft title covers", () => {
    const r = featureCoverage(["Booking: Book an appointment slot", "Send SMS reminder"], ["Book appointment", "SMS reminders to patients", "Generate invoice"]);
    expect(r).toEqual({ covered: 2, total: 3, share: 66.7, missed: ["Generate invoice"] });
  });
});
