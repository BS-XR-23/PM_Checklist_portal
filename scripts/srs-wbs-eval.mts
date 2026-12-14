// Measures the SRS to WBS assistant on a past project (plan section 8,
// "Proving it works"): runs the same prompt and code as the page, but on a
// local Ollama model, then compares the draft with the project's real WBS.
//
//   ollama pull qwen2.5:3b
//   npx tsx scripts/srs-wbs-eval.mts <srs.docx|.md|.txt> <real-wbs.xlsx|.csv|.txt> [--column "Task name"] [--model qwen2.5:3b] [--out draft.xlsx]
//
// The real WBS is a .txt with one task per line, or a spreadsheet: its task
// titles come from --column, else the first column named like Title, Task,
// Sub-feature or Feature. Prints coverage (target 70% or more), the real
// tasks the draft missed, the draft's mandays and the run time.
// Nothing leaves this machine: Ollama runs locally, and no database is used.
import { readFileSync } from "fs";
import * as XLSX from "xlsx";
import {
  EXTRACTION_SCHEMA,
  buildDraft,
  draftTaskTitle,
  draftTotals,
  extractionMessages,
  featureCoverage,
  parseDocx,
  parseExtraction,
  parseText,
  splitSections,
  type ExtractedFeature,
  type SrsSection,
} from "../lib/srs-wbs";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const column = flag("column");
const model = flag("model") ?? "qwen2.5:3b";
const out = flag("out");
const ollama = process.env.OLLAMA_URL ?? "http://127.0.0.1:11434";
const [srsPath, realPath] = args;
if (!srsPath || !realPath) {
  console.error("Usage: npx tsx scripts/srs-wbs-eval.mts <srs.docx|.md|.txt> <real-wbs.xlsx|.csv|.txt> [--column NAME] [--model qwen2.5:3b] [--out draft.xlsx]");
  process.exit(1);
}

function realTitles(path: string): string[] {
  if (/\.txt$/i.test(path)) return readFileSync(path, "utf8").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const wb = XLSX.read(readFileSync(path));
  const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
  const headers = Object.keys(rows[0] ?? {});
  const col = column ?? headers.find((h) => /^(title|task|task name|sub[- ]?feature|feature)$/i.test(h.trim()));
  if (!col) throw new Error(`No task column found among: ${headers.join(", ")}. Pass --column.`);
  return rows.map((r) => String(r[col] ?? "").trim()).filter(Boolean);
}

async function extract(section: SrsSection): Promise<ExtractedFeature[] | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${ollama}/api/chat`, {
      method: "POST",
      body: JSON.stringify({
        model,
        messages: extractionMessages(section),
        stream: false,
        format: EXTRACTION_SCHEMA,
        // Same limits as the browser: 4k context, 1,024 answer tokens.
        options: { temperature: attempt ? 0.5 : 0.2, num_ctx: 4096, num_predict: 1024 },
      }),
    });
    if (!res.ok) throw new Error(`Ollama: ${res.status} ${await res.text()}`);
    const j = (await res.json()) as { message?: { content?: string } };
    try {
      return parseExtraction(j.message?.content ?? "");
    } catch {
      // retry once, as the page does
    }
  }
  return null;
}

const blocks = /\.docx$/i.test(srsPath) ? parseDocx(readFileSync(srsPath)) : parseText(readFileSync(srsPath, "utf8"));
const sections = splitSections(blocks).filter((s) => s.include);
console.log(`${sections.length} sections to send (boilerplate skipped), model ${model}\n`);

const results: { section: SrsSection; features: ExtractedFeature[] }[] = [];
const failed: string[] = [];
const t0 = Date.now();
for (const s of sections) {
  const features = await extract(s);
  if (!features) {
    failed.push(s.title);
    console.log(`  ✗ ${s.title}`);
    continue;
  }
  results.push({ section: s, features });
  console.log(`  ✓ ${s.title}: ${features.reduce((n, f) => n + f.items.length, 0)} items`);
}
const seconds = Math.round((Date.now() - t0) / 1000);

const rows = buildDraft(results);
const totals = draftTotals(rows);
const real = realTitles(realPath);
const cov = featureCoverage(rows.map(draftTaskTitle), real);

console.log(`\nDraft: ${totals.modules} modules, ${totals.features} features, ${totals.items} items, ${totals.mandays} mandays`);
console.log(`Run time: ${seconds}s (${sections.length ? Math.round(seconds / sections.length) : 0}s per section)${failed.length ? `; failed: ${failed.join(", ")}` : ""}`);
console.log(`Coverage: ${cov.share}% of ${cov.total} real tasks (target 70%)`);
if (cov.missed.length) console.log(`Missed:\n${cov.missed.map((m) => `  - ${m}`).join("\n")}`);

if (out) {
  const sheet = XLSX.utils.json_to_sheet(
    rows.map((r) => ({ "WBS#": r.wbsNumber, Title: draftTaskTitle(r), "Story Points": r.mandays, Module: r.module, Feature: r.feature, "Work item": r.item, Size: r.size, "SRS section": r.sectionTitle }))
  );
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, "Draft WBS");
  XLSX.writeFile(wb, out);
  console.log(`\nDraft written to ${out}`);
}
