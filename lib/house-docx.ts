// The BS23 house look for client-facing Word reports (sprint and UAT reports):
// Arial, a centred project title, dark-blue section headings, tables with a
// dark-blue header row and a light-blue first column, US Letter with 1"
// margins (content 9360 twips wide). Pure; builds on lib/docx-writer.ts.

import PizZip from "pizzip";
import { esc, run, type Run } from "@/lib/docx-writer";

export const DARK = "1F3864";
export const LIGHT = "D5E8F0";
const GREY = "CCCCCC";
export const CONTENT_WIDTH = 9360;

function p(content: string | Run[], opts: { style?: string; align?: "center" } = {}): string {
  const runs = typeof content === "string" ? run({ text: content }) : content.map(run).join("");
  const props = [opts.style ? `<w:pStyle w:val="${opts.style}"/>` : "", opts.align ? `<w:jc w:val="${opts.align}"/>` : ""].join("");
  return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}${runs}</w:p>`;
}

export const h1 = (text: string) => p(text, { style: "Heading1", align: "center" });
export const h2 = (text: string) => p(text, { style: "Heading2" });
export const paragraph = (content: string | Run[]) => p(content);
/** "Label: value" on one line, the label bold. */
export const labelled = (label: string, value: string) => p([{ text: `${label} `, bold: true }, { text: value }]);

type CellOpts = { width: number; fill?: string; color?: string; bold?: boolean; span?: number };

function tc(text: string, o: CellOpts): string {
  const props = [
    `<w:tcW w:w="${o.width}" w:type="dxa"/>`,
    o.span && o.span > 1 ? `<w:gridSpan w:val="${o.span}"/>` : "",
    o.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.fill}"/>` : "",
  ].join("");
  return `<w:tc><w:tcPr>${props}</w:tcPr>${p([{ text, bold: o.bold, color: o.color }])}</w:tc>`;
}

const headCell = (text: string, width: number, span?: number) => tc(text, { width, fill: DARK, color: "FFFFFF", bold: true, span });

function tbl(widths: number[], rows: string[]): string {
  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  return `<w:tbl><w:tblPr><w:tblStyle w:val="HouseGrid"/><w:tblW w:w="${CONTENT_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows.join("")}</w:tbl>${p("")}`;
}

/** A data table: dark header row, the first column shaded light blue and bold. Widths sum to 9360. */
export function houseTable(headers: string[], rows: string[][], widths: number[]): string {
  const head = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headers.map((h, i) => headCell(h, widths[i])).join("")}</w:tr>`;
  const body = rows.map((r) => `<w:tr>${r.map((c, i) => tc(c, { width: widths[i], fill: i === 0 ? LIGHT : undefined, bold: i === 0 })).join("")}</w:tr>`);
  return tbl(widths, [head, ...body]);
}

/** The report header: label/value pairs two to a row, then full-width rows (e.g. the sprint goal). */
export function metaTable(pairs: [string, string, string, string][], wide: [string, string][]): string {
  const w = [2040, 2640, 2040, 2640];
  const rows = [
    ...pairs.map(([l1, v1, l2, v2]) => `<w:tr>${headCell(l1, w[0])}${tc(v1, { width: w[1] })}${headCell(l2, w[2])}${tc(v2, { width: w[3] })}</w:tr>`),
    ...wide.map(([l, v]) => `<w:tr>${headCell(l, w[0])}${tc(v, { width: w[1] + w[2] + w[3], span: 3 })}</w:tr>`),
  ];
  return tbl(w, rows);
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="000000"/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="${DARK}"/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="HouseGrid"><w:name w:val="House Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="${GREY}"/><w:left w:val="single" w:sz="4" w:color="${GREY}"/><w:bottom w:val="single" w:sz="4" w:color="${GREY}"/><w:right w:val="single" w:sz="4" w:color="${GREY}"/><w:insideH w:val="single" w:sz="4" w:color="${GREY}"/><w:insideV w:val="single" w:sz="4" w:color="${GREY}"/></w:tblBorders><w:tblCellMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

/** Wraps a body into a finished US Letter .docx in the house style. */
export function housePackage(body: string): Buffer {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const zip = new PizZip();
  zip.file("[Content_Types].xml", CONTENT_TYPES);
  zip.file("_rels/.rels", ROOT_RELS);
  zip.file("word/_rels/document.xml.rels", DOC_RELS);
  zip.file("word/styles.xml", STYLES);
  zip.file("word/document.xml", document);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}

export { esc };
