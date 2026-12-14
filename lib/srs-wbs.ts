import PizZip from "pizzip";
import { z } from "zod";
import { normalizeTaskTitle } from "@/lib/format";

// SRS → draft WBS (experimental AI assistant, plan section 8).
//
// The small in-browser model only does one easy job: list the features in
// ONE short section of the SRS as JSON. Everything else is plain code in this
// file: reading the .docx, splitting it by headings, choosing which sections
// to send, merging the answers, numbering the WBS and turning S/M/L sizes into
// mandays. Pure and browser-safe (no server imports) — tested in
// srs-wbs.test.ts; the page runs it in the PM's browser.

export type SrsBlock = { kind: "heading"; level: number; text: string } | { kind: "text"; text: string };

export type SrsSection = {
  id: string;
  /** Heading path, outermost first, e.g. ["Functional requirements", "User management"]. */
  path: string[];
  title: string;
  /** The module this section's features roll up under in the WBS. */
  module: string;
  text: string;
  /** Sent to the model unless the PM unticks it; boilerplate starts unticked. */
  include: boolean;
};

export type Size = "S" | "M" | "L";
export const SIZES: Size[] = ["S", "M", "L"];
export type SizeDays = Record<Size, number>;
/** Default mandays per size; the PM edits these on the review screen. */
export const DEFAULT_SIZE_DAYS: SizeDays = { S: 1, M: 3, L: 6 };

/** About 1,800 tokens of SRS text per call, so prompt + answer fit a 4k-context model. */
export const MAX_SECTION_CHARS = 6000;

// --- Reading the SRS -------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    }
    return ENTITIES[e.toLowerCase()] ?? "";
  });
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Text of one <w:p>: its <w:t> runs, with tabs and breaks as spaces. */
function paragraphText(pXml: string): string {
  let out = "";
  const re = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(?:tab|br|cr)\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(pXml))) out += m[1] !== undefined ? decodeXml(m[1]) : " ";
  return clean(out);
}

/** Heading level (1-9) per style id, from word/styles.xml: "heading N" names, or an outline level on the style. */
function headingStyles(stylesXml: string): Map<string, number> {
  const map = new Map<string, number>();
  const re = /<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stylesXml))) {
    const [, id, body] = m;
    const name = /<w:name w:val="([^"]+)"/.exec(body)?.[1] ?? "";
    const byName = /^heading\s*(\d)$/i.exec(name.trim());
    const outline = /<w:outlineLvl w:val="(\d)"/.exec(body);
    if (byName) map.set(id, Number(byName[1]));
    else if (outline && Number(outline[1]) < 9) map.set(id, Number(outline[1]) + 1);
    else if (/^title$/i.test(name.trim())) map.set(id, 0);
  }
  return map;
}

function paragraphLevel(pXml: string, styles: Map<string, number>): number | null {
  const outline = /<w:outlineLvl w:val="(\d)"/.exec(pXml);
  if (outline && Number(outline[1]) < 9) return Number(outline[1]) + 1;
  const style = /<w:pStyle w:val="([^"]+)"/.exec(pXml)?.[1];
  if (!style) return null;
  if (styles.has(style)) return styles.get(style)!;
  const fallback = /^heading\s*(\d)$/i.exec(style);
  return fallback ? Number(fallback[1]) : null;
}

/**
 * The SRS body as headings and text blocks, in reading order. A table row
 * becomes one text block with its cells joined by " | " — requirement
 * tables ("FR-01 | User can log in | High") are common in SRSs.
 */
export function parseDocx(data: ArrayBuffer | Uint8Array): SrsBlock[] {
  const zip = new PizZip(data);
  const doc = zip.file("word/document.xml")?.asText();
  if (!doc) throw new Error("This doesn't look like a Word (.docx) file.");
  const styles = headingStyles(zip.file("word/styles.xml")?.asText() ?? "");
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(doc)?.[1] ?? doc;

  const blocks: SrsBlock[] = [];
  // Top-level tables and paragraphs, in order. Tables are taken whole so
  // their inner paragraphs don't also show up as loose text.
  const re = /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    const chunk = m[0];
    if (chunk.startsWith("<w:tbl>")) {
      for (const row of chunk.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) ?? []) {
        const cells = (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map((c) =>
          clean((c.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g) ?? []).map(paragraphText).join(" "))
        );
        const text = cells.filter(Boolean).join(" | ");
        if (text) blocks.push({ kind: "text", text });
      }
      continue;
    }
    const text = paragraphText(chunk);
    if (!text) continue;
    const level = paragraphLevel(chunk, styles);
    blocks.push(level !== null && level > 0 && text.length <= 150 ? { kind: "heading", level, text } : { kind: "text", text });
  }
  return blocks;
}

/**
 * Plain text or Markdown (pasted, .txt, .md). Headings are "#" lines, or
 * short numbered lines like "3.2 User management" (level = number depth).
 */
export function parseText(input: string): SrsBlock[] {
  const blocks: SrsBlock[] = [];
  for (const raw of input.replace(/\r\n?/g, "\n").split("\n")) {
    const line = clean(raw);
    if (!line) continue;
    const md = /^(#{1,6})\s+(.+)$/.exec(line);
    if (md) {
      blocks.push({ kind: "heading", level: md[1].length, text: clean(md[2].replace(/#+$/, "")) });
      continue;
    }
    const num = /^(\d+(?:\.\d+){0,4})\.?\s+(\S.*)$/.exec(line);
    if (num && line.length <= 90 && !/[.:;,]$/.test(line) && /^[A-Z]/.test(num[2])) {
      blocks.push({ kind: "heading", level: num[1].split(".").length, text: line });
      continue;
    }
    blocks.push({ kind: "text", text: line.replace(/^[-*•]\s+/, "") });
  }
  return blocks;
}

// --- Sections --------------------------------------------------------------

/**
 * Sections whose title says they hold no buildable features. They start
 * unticked; the PM can tick any of them back.
 */
const BOILERPLATE = [
  /table of contents|^contents$/,
  /revision|version history|change (log|history)|document (control|history|information)/,
  /introduction|^purpose|overview of (this|the) document|document overview|about this document/,
  /definition|acronym|abbreviation|glossary|terminolog/,
  /reference|^appendix|^annex/,
  /convention|intended audience|reading suggestion/,
  /approval|sign[- ]?off|signature|distribution list/,
  /assumption|dependenc|constraint|out of scope|risk/,
  /non[- ]?functional|quality attribute/,
];

export function isBoilerplate(title: string): boolean {
  const t = title.toLowerCase().replace(/^[\d.\s]+/, "").trim();
  return BOILERPLATE.some((re) => re.test(t));
}

const stripNumber = (title: string) => clean(title.replace(/^(\d+(\.\d+)*\.?|[A-Z]\.|[IVX]+\.)\s+/, "")) || clean(title);

/**
 * Heading level whose headings become WBS modules: the shallowest level that
 * occurs more than once (a lone level-1 heading is usually the document's
 * title, so its children are the modules).
 */
export function moduleLevel(blocks: SrsBlock[]): number {
  const counts = new Map<number, number>();
  for (const b of blocks) if (b.kind === "heading") counts.set(b.level, (counts.get(b.level) ?? 0) + 1);
  const levels = Array.from(counts.keys()).sort((a, b) => a - b);
  return levels.find((l) => (counts.get(l) ?? 0) > 1) ?? levels[0] ?? 1;
}

function chunkText(paragraphs: string[], maxChars: number): string[] {
  const chunks: string[] = [];
  let cur = "";
  for (const p0 of paragraphs) {
    // A single paragraph over the limit is cut at sentence ends.
    const pieces = p0.length <= maxChars ? [p0] : p0.match(new RegExp(`[\\s\\S]{1,${maxChars}}(?=\\s|$)`, "g")) ?? [p0.slice(0, maxChars)];
    for (const p of pieces) {
      if (cur && cur.length + 1 + p.length > maxChars) {
        chunks.push(cur);
        cur = "";
      }
      cur = cur ? `${cur}\n${p}` : p;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/**
 * One section per heading that has text under it; a long section is cut
 * into parts at paragraph ends. Text before the first heading goes in a
 * "General" section.
 */
export function splitSections(blocks: SrsBlock[], maxChars = MAX_SECTION_CHARS): SrsSection[] {
  const modLevel = moduleLevel(blocks);
  const sections: SrsSection[] = [];
  const stack: { level: number; text: string }[] = [];
  let paragraphs: string[] = [];

  const flush = () => {
    if (paragraphs.length === 0) return;
    const path = stack.map((s) => stripNumber(s.text));
    const title = path[path.length - 1] ?? "General";
    const moduleEntry = stack.find((s) => s.level >= modLevel) ?? stack[stack.length - 1];
    const moduleName = moduleEntry ? stripNumber(moduleEntry.text) : "General";
    const boiler = stack.some((s) => isBoilerplate(s.text));
    const parts = chunkText(paragraphs, maxChars);
    parts.forEach((text, i) => {
      sections.push({
        id: `s${sections.length + 1}`,
        path: path.length ? path : ["General"],
        title: parts.length > 1 ? `${title} (part ${i + 1} of ${parts.length})` : title,
        module: moduleName,
        text,
        include: !boiler,
      });
    });
    paragraphs = [];
  };

  for (const b of blocks) {
    if (b.kind === "heading") {
      flush();
      while (stack.length && stack[stack.length - 1].level >= b.level) stack.pop();
      stack.push({ level: b.level, text: b.text });
    } else {
      paragraphs.push(b.text);
    }
  }
  flush();
  return sections;
}

// --- The model's one job ---------------------------------------------------

export const EXTRACTION_SCHEMA = {
  type: "object",
  properties: {
    features: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          items: {
            type: "array",
            items: {
              type: "object",
              properties: { name: { type: "string" }, size: { type: "string", enum: SIZES } },
              required: ["name", "size"],
            },
          },
        },
        required: ["name", "items"],
      },
    },
  },
  required: ["features"],
} as const;

export const EXTRACTION_SYSTEM_PROMPT = [
  "You turn one section of a software requirements specification (SRS) into work items for a work breakdown structure.",
  "Reply with JSON only, in this shape:",
  '{"features":[{"name":"Feature name","items":[{"name":"Work item","size":"S"}]}]}',
  "Rules:",
  "- A feature is a capability users get, named in 2-6 words (e.g. \"User registration\").",
  "- Items are the pieces a developer builds for it, each half a day to a week of work: short verb phrases (e.g. \"Reset password by email link\"), 1-6 per feature.",
  "- Put the small details of one screen (fields shown, filters, messages) in one item; never list a display detail or a confirmation message as its own item.",
  "- Size each item: S = about a day (a simple screen, form or list); M = 2-4 days (business rules, validation, or one integration); L = 5 days or more (a complex workflow, a payment gateway, real-time updates, or several integrations).",
  "- Use only what this section says. Do not invent features. Do not add testing, deployment or documentation items.",
  "- If the section describes no software to build (only background, goals or definitions), reply {\"features\":[]}.",
  "Example. Section: Orders > Checkout. \"Customers review the cart, enter a delivery address and pay by card through Stripe. The order page shows the items, prices and delivery date. Customers get an email confirmation.\"",
  'Answer: {"features":[{"name":"Checkout","items":[{"name":"Cart review and delivery address form","size":"S"},{"name":"Card payment through Stripe","size":"L"},{"name":"Order page with items, prices and delivery date","size":"S"},{"name":"Order confirmation email","size":"S"}]}]}',
].join("\n");

export function extractionMessages(section: Pick<SrsSection, "path" | "text">): { role: "system" | "user"; content: string }[] {
  return [
    { role: "system", content: EXTRACTION_SYSTEM_PROMPT },
    { role: "user", content: `Section: ${section.path.join(" > ")}\n\n${section.text}` },
  ];
}

export type ExtractedFeature = { name: string; items: { name: string; size: Size }[] };

const itemSchema = z.object({ name: z.string(), size: z.string().optional() });
const answerSchema = z.object({
  features: z.array(z.object({ name: z.string(), items: z.array(z.union([itemSchema, z.string()])).optional() })),
});

const tidyName = (s: string, max: number) => clean(s).replace(/^[-*•\d.)\s]+/, "").replace(/[.;,]+$/, "").slice(0, max).trim();

/**
 * The model's answer, checked and tidied. Throws if it isn't the expected
 * JSON (the caller retries once, then reports the section as failed).
 * Small models drift, so a missing or odd size becomes M and an item given
 * as a bare string is accepted.
 */
export function parseExtraction(answer: string): ExtractedFeature[] {
  const start = answer.indexOf("{");
  const end = answer.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("The model didn't answer with JSON.");
  const parsed = answerSchema.parse(JSON.parse(answer.slice(start, end + 1)));
  const out: ExtractedFeature[] = [];
  for (const f of parsed.features) {
    // The model sometimes echoes the heading path ("Appointments > Payments") as the name.
    const name = tidyName(f.name.split(/\s+>\s+/).pop() ?? "", 120);
    if (!name) continue;
    const seen = new Set<string>();
    const items: ExtractedFeature["items"] = [];
    for (const raw of f.items ?? []) {
      const it = typeof raw === "string" ? { name: raw, size: undefined } : raw;
      const itemName = tidyName(it.name, 160);
      const key = normalizeTaskTitle(itemName);
      if (!itemName || seen.has(key)) continue;
      seen.add(key);
      const size = (it.size ?? "").trim().toUpperCase();
      items.push({ name: itemName, size: size === "S" || size === "L" ? size : "M" });
    }
    // A feature with no items is still work: keep it as one M item.
    out.push({ name, items: items.length ? items : [{ name, size: "M" }] });
  }
  return out;
}

// --- The draft WBS ---------------------------------------------------------

export type DraftRow = {
  key: string;
  module: string;
  feature: string;
  item: string;
  size: Size;
  mandays: number;
  /** True once the PM types their own mandays; a size-table change then leaves the row alone. */
  daysEdited: boolean;
  include: boolean;
  /** Where in the SRS it came from, for the PM to check. */
  sectionTitle: string;
  wbsNumber: string;
};

/**
 * Merge the answers into WBS rows: modules in SRS order, features with the
 * same name inside a module merged (a long section's parts often repeat
 * one), duplicate items dropped. Mandays come from the size table.
 */
export function buildDraft(
  results: { section: Pick<SrsSection, "module" | "title">; features: ExtractedFeature[] }[],
  sizeDays: SizeDays = DEFAULT_SIZE_DAYS
): DraftRow[] {
  const rows: DraftRow[] = [];
  const seen = new Set<string>();
  // Rows grouped module → feature in first-seen order.
  const order = new Map<string, Map<string, DraftRow[]>>();
  let n = 0;
  for (const { section, features } of results) {
    const moduleKey = normalizeTaskTitle(section.module);
    if (!order.has(moduleKey)) order.set(moduleKey, new Map());
    const featureMap = order.get(moduleKey)!;
    for (const f of features) {
      const featureKey = normalizeTaskTitle(f.name);
      if (!featureMap.has(featureKey)) featureMap.set(featureKey, []);
      const list = featureMap.get(featureKey)!;
      for (const it of f.items) {
        const dedupe = `${moduleKey}|${featureKey}|${normalizeTaskTitle(it.name)}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        list.push({
          key: `r${++n}`,
          module: section.module,
          feature: list[0]?.feature ?? f.name,
          item: it.name,
          size: it.size,
          mandays: sizeDays[it.size],
          daysEdited: false,
          include: true,
          sectionTitle: section.title,
          wbsNumber: "",
        });
      }
    }
  }
  order.forEach((featureMap) => featureMap.forEach((list) => rows.push(...list)));
  return numberDraft(rows);
}

/** WBS numbers module.feature.item over the included rows; excluded rows get none. */
export function numberDraft(rows: DraftRow[]): DraftRow[] {
  const modules = new Map<string, { n: number; features: Map<string, { n: number; items: number }> }>();
  return rows.map((r) => {
    if (!r.include) return { ...r, wbsNumber: "" };
    const mk = normalizeTaskTitle(r.module);
    if (!modules.has(mk)) modules.set(mk, { n: modules.size + 1, features: new Map() });
    const mod = modules.get(mk)!;
    const fk = normalizeTaskTitle(r.feature);
    if (!mod.features.has(fk)) mod.features.set(fk, { n: mod.features.size + 1, items: 0 });
    const feat = mod.features.get(fk)!;
    feat.items += 1;
    return { ...r, wbsNumber: `${mod.n}.${feat.n}.${feat.items}` };
  });
}

/** New size table: rows whose mandays the PM hasn't typed follow it. */
export function applySizeDays(rows: DraftRow[], sizeDays: SizeDays): DraftRow[] {
  return rows.map((r) => (r.daysEdited ? r : { ...r, mandays: sizeDays[r.size] }));
}

export function draftTotals(rows: DraftRow[]): { items: number; features: number; modules: number; mandays: number } {
  const inc = rows.filter((r) => r.include);
  return {
    items: inc.length,
    features: new Set(inc.map((r) => `${normalizeTaskTitle(r.module)}|${normalizeTaskTitle(r.feature)}`)).size,
    modules: new Set(inc.map((r) => normalizeTaskTitle(r.module))).size,
    mandays: Math.round(inc.reduce((s, r) => s + r.mandays, 0) * 100) / 100,
  };
}

/** The title a draft row gets as a WBS task. */
export function draftTaskTitle(r: Pick<DraftRow, "feature" | "item">): string {
  return normalizeTaskTitle(r.feature) === normalizeTaskTitle(r.item) ? r.item : `${r.feature}: ${r.item}`;
}

// --- Measuring the spike ---------------------------------------------------

const words = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !["the", "and", "for", "with", "from", "user", "users"].includes(w))
      // Crude plural folding, so "reminders" matches "reminder".
      .map((w) => (w.length > 3 ? w.replace(/ies$/, "y").replace(/s$/, "") : w))
  );

/**
 * Share of a real WBS's task titles that some draft title covers (half or
 * more of the real title's words appear in it) — the spike's "feature
 * coverage" measure, target 70% or more.
 */
export function featureCoverage(draftTitles: string[], realTitles: string[]): { covered: number; total: number; share: number; missed: string[] } {
  const drafts = draftTitles.map(words);
  const missed: string[] = [];
  let covered = 0;
  for (const real of realTitles) {
    const rw = words(real);
    if (rw.size === 0) continue;
    const hit = drafts.some((dw) => {
      let common = 0;
      rw.forEach((w) => {
        if (dw.has(w)) common++;
      });
      return common / rw.size >= 0.5;
    });
    if (hit) covered++;
    else missed.push(real);
  }
  const total = covered + missed.length;
  return { covered, total, share: total ? Math.round((covered / total) * 1000) / 10 : 0, missed };
}
