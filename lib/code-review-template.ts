// BS23's code review checklist as an Excel file, in the layout and colours of
// the original: the checklist and its Guide Line tab. Blank to fill in, or
// filled with a review someone completed in the portal. Pure — tested in
// code-review-template.test.ts. lib/code-review-core.ts reads it back.

import { STANDARD_CHECKS, type ReviewFacts } from "@/lib/code-review-core";
import { buildStyledWorkbook, type Cell, type Sheet } from "@/lib/xlsx-writer";

const FEATURE_COLORS: Record<string, string> = {
  "Requirements & Functionality": "FFE2EFDA",
  "Maintainability & Best Practices": "FFDDEBF7",
  "Code Formatting": "FFFFF2CC",
  Performance: "FFEDEDED",
  "Version Controlling": "FFFCE4D6",
  Testing: "FFD6DCE4",
  Security: "FFC6E0B4",
};
const FEATURES = Object.keys(FEATURE_COLORS);

type Rule = { feature: string; question: string; parameter?: string; required?: boolean; remarks?: string };
const M = "Maintainability & Best Practices";
const F = "Code Formatting";
const V = "Version Controlling";

/** The Guide Line tab, as BS23 wrote it (two spellings corrected). */
const GUIDE: Rule[] = [
  { feature: "Requirements & Functionality", question: "Have the requirements been met?" },
  { feature: "Requirements & Functionality", question: "Will new feature impact existing functionality?", remarks: "Reviewer will check by unit/Integration testing. (If available)" },
  {
    feature: M,
    question: "Is the code easy to read?",
    parameter:
      "Naming Strategy: Use intention revealing name / meaningful name.\nNaming Strategy: Pick one word per concept\nCode should be readable/easier to understand.\nNaming Strategy: Use solution/problem domain name.\nIs Magic values avoided?",
    remarks:
      "Could the code be made simpler? Would another developer be able to easily understand and use this code when they come across it in the future\n\nMagic Value: here's something magic if we use 1 week = 604,800 ms but highly recommended to use 1 week = 7*24*60*60",
  },
  { feature: M, question: "Is the code not repeated (DRY Principle)?" },
  { feature: M, question: "Is the code method/class not too long?", remarks: "Method: 20~30; Class: 100~200" },
  { feature: M, question: "Relevant Parameters are configurable? (Arch)", remarks: "Avoid hardcoding values." },
  { feature: M, question: "Follow Single Responsibility principle?" },
  { feature: M, question: "Are different errors handled correctly? Are errors and warnings logged?", remarks: "Proper error message and error log." },
  {
    feature: M,
    question: "Add meaningful Comments and avoid unnecessary comments?",
    parameter: "Remove the commented code as this is always a blocker, while going through the code. Commented code can be obtained from Source Control (like SVN), if required.",
  },
  { feature: M, question: "Minimal nesting used/loop and DB calling." },
  { feature: F, question: "Is the code formatted correctly?", parameter: "Make sure code formatting applied, must maintain proper indentation.", remarks: "Use recommended linting tools based on code base." },
  { feature: F, question: "Unnecessary whitespace removed?" },
  { feature: F, question: "Proper naming convention followed?", parameter: "Pascal, CamelCase, proper wording so on....." },
  { feature: F, question: "Same formatting throughout the code base." },
  {
    feature: F,
    question: "Code is fitted to the monitor screen?",
    parameter:
      "Code should fit in the standard 14-inch laptop screen. There shouldn't be a need to scroll horizontally to view the code. In a 21-inch monitor, other windows (toolbox, properties etc.) can be opened while modifying code, so always write code keeping in view a 14-inch monitor.",
    required: false,
  },
  { feature: F, question: "Properly Aligned?", parameter: "Use alignments (left margin), proper white space. Also ensure that code block starting point and ending point are easily identifiable" },
  { feature: "Performance", question: "Optimize code- DB query, Looping, Conditions, Proper data type", remarks: "Avoid unnecessary" },
  { feature: V, question: "Maintain environment and feature branch", parameter: "Proper branching" },
  { feature: V, question: "Proper commit message", parameter: "Short code commit." },
  { feature: V, question: "Pull/merge request" },
  { feature: V, question: "Use tagging", required: false },
  { feature: "Testing", question: "Unit test code coverage", parameter: "Test case and unit testing", required: false },
  { feature: "Testing", question: "Integration test feature coverage", required: false },
  { feature: "Security", question: "Use Sonarlint and security vulnerability analysis tool", required: false },
];

// cellXfs: 0 plain, 1 header label, 2 header value, 3 heading, 4 comment, then three per
// feature (name, text, centred), in FEATURES order.
const HEAD_LABEL = 1;
const HEAD_VALUE = 2;
const HEADING = 3;
const COMMENT = 4;
const styleOf = (feature: string, kind: 0 | 1 | 2) => 5 + FEATURES.indexOf(feature) * 3 + kind;
const YES_DXF = 0;
const NO_DXF = 1;

const solid = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
const xf = (font: number, fill: number, border: number, align: string) =>
  `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align} wrapText="1"/></xf>`;
const FILLS = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', solid("FFD9E1F2"), solid("FF00B050"), ...FEATURES.map((f) => solid(FEATURE_COLORS[f]))];
const XFS = [
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`,
  xf(1, 2, 1, 'horizontal="right" vertical="center"'),
  xf(0, 2, 1, 'horizontal="left" vertical="center"'),
  xf(2, 3, 1, 'horizontal="center" vertical="center"'),
  xf(0, 0, 1, 'vertical="top"'),
  ...FEATURES.flatMap((_, i) => [xf(1, 4 + i, 1, 'horizontal="center" vertical="center"'), xf(0, 4 + i, 1, 'vertical="center"'), xf(0, 4 + i, 1, 'horizontal="center" vertical="center"')]),
];
const side = (s: string) => `<${s} style="thin"><color rgb="FF000000"/></${s}>`;
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="${FILLS.length}">${FILLS.join("")}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${["left", "right", "top", "bottom"].map(side).join("")}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${XFS.length}">${XFS.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="2"><dxf><font><color rgb="FF006100"/></font><fill><patternFill><bgColor rgb="FFC6EFCE"/></patternFill></fill></dxf><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs></styleSheet>`;

/** Merges for column A: one block per run of rows with the same feature. */
function featureMerges(rows: { feature: string; row: number; last: number }[]): string[] {
  const merges: string[] = [];
  for (let i = 0; i < rows.length; ) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1].feature === rows[i].feature) j++;
    if (rows[j].last > rows[i].row) merges.push(`A${rows[i].row}:A${rows[j].last}`);
    i = j + 1;
  }
  return merges;
}

type TemplateInput = { projectName: string; date: string; review?: ReviewFacts };

function checklistSheet(input: TemplateInput): Sheet {
  const h = (v: string, s = HEAD_VALUE): Cell => ({ v, s });
  const label = (v: string) => h(v, HEAD_LABEL);
  const r = input.review;
  const rows: Cell[][] = [
    [],
    [label("Project Name"), h(input.projectName), label("Git Branch"), h(r?.branch ?? ""), h("")],
    [label("Date"), h(r?.reviewedOn ?? input.date), label("Pull Request"), h(r?.pullRequest ?? ""), h("")],
    [label("Participants"), h(r?.participants ?? "Author: ; Reviewers: "), label("Review Type"), h(r?.reviewType ?? ""), h("")],
    [],
    ["Feature", "Checklist", "Preference", "Review Status", "Review Comment"].map((v) => ({ v, s: HEADING })),
  ];
  const merges = ["D2:E2", "D3:E3", "D4:E4"];
  const rowHeights: Record<number, number> = { 6: 18 };
  const spans: { feature: string; row: number; last: number }[] = [];
  for (const c of STANDARD_CHECKS) {
    const row = rows.length + 1;
    const lines = c.key === "formatting" ? 3 : 1; // three rows for its comment, as in the original
    const answered = r?.checks.find((x) => x.key === c.key);
    for (let i = 0; i < lines; i++) {
      const v = (text: string) => (i === 0 ? text : "");
      rows.push([
        { v: v(c.feature), s: styleOf(c.feature, 0) },
        { v: v(c.question), s: styleOf(c.feature, 1) },
        { v: v(c.required ? "Required" : "Recommended"), s: styleOf(c.feature, 2) },
        { v: v(answered?.value ?? ""), s: styleOf(c.feature, 2) },
        { v: v(answered?.comment ?? ""), s: COMMENT },
      ]);
      const base = lines > 1 ? 20 : c.question.length > 75 ? 34 : 30;
      // Excel doesn't grow a row for a long comment it didn't type itself.
      const commentLines = i === 0 && answered?.comment ? answered.comment.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 62)), 0) : 0;
      rowHeights[row + i] = Math.max(base, 15.5 * commentLines);
    }
    if (lines > 1) merges.push(...["B", "C", "D"].map((col) => `${col}${row}:${col}${row + lines - 1}`));
    spans.push({ feature: c.feature, row, last: row + lines - 1 });
  }
  const answers = `D7:D${rows.length}`;
  return {
    name: "Code Review Checklist",
    rows,
    merges: [...merges, ...featureMerges(spans)],
    colWidths: [22, 74, 16, 16, 60],
    rowHeights,
    fitWidth: true,
    dropdowns: [{ range: answers, options: ["YES", "NO", "N/A"], hint: "YES, NO or N/A. For test coverage, a percentage such as 40%." }],
    highlights: [
      { range: answers, equals: "YES", dxf: YES_DXF },
      { range: answers, equals: "NO", dxf: NO_DXF },
      { range: answers, equals: "0%", dxf: NO_DXF },
    ],
  };
}

function guideSheet(): Sheet {
  const rows: Cell[][] = [["Feature", "Checklist", "Parameter", "Preference", "Remarks /Notes/ Example"].map((v) => ({ v, s: HEADING }))];
  const spans: { feature: string; row: number; last: number }[] = [];
  const rowHeights: Record<number, number> = { 1: 18 };
  let previous = "";
  for (const g of GUIDE) {
    const row = rows.length + 1;
    const text = styleOf(g.feature, 1);
    rows.push([
      { v: g.feature === previous ? "" : g.feature, s: styleOf(g.feature, 0) },
      { v: g.question, s: text },
      { v: g.parameter ?? "", s: text },
      { v: g.required === false ? "Recommended" : "Required", s: styleOf(g.feature, 2) },
      { v: g.remarks ?? "", s: text },
    ]);
    // Excel doesn't grow rows for wrapped text it didn't type itself.
    const lines = (t: string | undefined, width: number) => (t ?? "").split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / width)), 0);
    rowHeights[row] = 15.5 * Math.max(1, lines(g.question, 48), lines(g.parameter, 48), lines(g.remarks, 56));
    spans.push({ feature: g.feature, row, last: row });
    previous = g.feature;
  }
  return { name: "Guide Line", rows, merges: featureMerges(spans), colWidths: [22, 48, 48, 16, 56], rowHeights, fitWidth: true };
}

export function buildCodeReviewTemplate(input: TemplateInput): Buffer {
  return buildStyledWorkbook([checklistSheet(input), guideSheet()], STYLES);
}
