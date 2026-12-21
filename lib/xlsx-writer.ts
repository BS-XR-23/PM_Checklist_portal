// A small SpreadsheetML writer with the BS23 house styles (navy section bars,
// pale-blue sub-headers, green metric cells, grey borders), for the CPI
// report. The SheetJS build we use can't write cell styles, hence this. Pure —
// values only (no formulas), so every viewer shows the numbers as made.

import PizZip from "pizzip";
import { esc } from "@/lib/docx-writer";

export type CellStyle = "plain" | "title" | "bar" | "sub" | "text" | "num" | "int" | "pct" | "metricLabel" | "metric" | "note" | "bold";
/** `s` is a house style, or a cellXfs index when the workbook brings its own styles.xml. */
export type Cell = { v: string | number | null; s?: CellStyle | number } | string | number | null;

export type Sheet = {
  name: string;
  /** Row-major; undefined/null cells are left empty. */
  rows: Cell[][];
  merges?: string[]; // "B3:G3"
  colWidths?: number[]; // characters, from column A
  /** Freeze panes at this cell, e.g. "B6". */
  freeze?: string;
  /** Points, by row number from 1. */
  rowHeights?: Record<number, number>;
  /** Cells that offer a list: { range: "D7:D23", options: ["YES", "NO"] }. Other values are still allowed. */
  dropdowns?: { range: string; options: string[]; hint: string }[];
  /** Prints landscape, as wide as one page. */
  fitWidth?: boolean;
  /** Cells coloured by what they say. `dxf` is an index into the workbook's own styles.xml. */
  highlights?: { range: string; equals: string | number; dxf: number }[];
};

// cellXfs index for each style — must match STYLES below.
const XF: Record<CellStyle, number> = { plain: 0, title: 1, bar: 2, sub: 3, text: 4, num: 5, int: 6, pct: 7, metricLabel: 8, metric: 9, note: 10, bold: 11 };

export function colName(index: number): string {
  let n = index + 1;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function cellXml(ref: string, cell: Cell): string {
  if (cell === null || cell === undefined) return "";
  const { v, s } = typeof cell === "object" ? cell : { v: cell, s: undefined };
  const style = s ? ` s="${typeof s === "number" ? s : XF[s]}"` : "";
  if (v === null || v === undefined || v === "") return s ? `<c r="${ref}"${style}/>` : "";
  if (typeof v === "number") return Number.isFinite(v) ? `<c r="${ref}"${style}><v>${v}</v></c>` : `<c r="${ref}"${style}/>`;
  return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
}

function sheetXml(sheet: Sheet): string {
  const rows = sheet.rows
    .map((cells, r) => {
      const inner = cells.map((c, i) => cellXml(`${colName(i)}${r + 1}`, c)).join("");
      const ht = sheet.rowHeights?.[r + 1];
      return inner || ht ? `<row r="${r + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${inner}</row>` : "";
    })
    .join("");
  const cols = sheet.colWidths?.length ? `<cols>${sheet.colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "";
  let view = `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;
  if (sheet.freeze) {
    const m = /^([A-Z]+)(\d+)$/.exec(sheet.freeze)!;
    const colIdx = m[1].split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
    const rowIdx = Number(m[2]) - 1;
    const split = [colIdx ? `xSplit="${colIdx}"` : "", rowIdx ? `ySplit="${rowIdx}"` : ""].join(" ");
    view = `<sheetViews><sheetView workbookViewId="0"><pane ${split} topLeftCell="${sheet.freeze}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>`;
  }
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";
  const highlights = (sheet.highlights ?? [])
    .map((h, i) => `<conditionalFormatting sqref="${h.range}"><cfRule type="cellIs" dxfId="${h.dxf}" priority="${i + 1}" operator="equal"><formula>${typeof h.equals === "number" ? h.equals : esc(`"${h.equals}"`)}</formula></cfRule></conditionalFormatting>`)
    .join("");
  const dropdowns = sheet.dropdowns?.length
    ? `<dataValidations count="${sheet.dropdowns.length}">${sheet.dropdowns
        .map((d) => `<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="0" prompt="${esc(d.hint)}" sqref="${d.range}"><formula1>${esc(`"${d.options.join(",")}"`)}</formula1></dataValidation>`)
        .join("")}</dataValidations>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${sheet.fitWidth ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ""}${view}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData>${merges}${highlights}${dropdowns}${sheet.fitWidth ? '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : ""}</worksheet>`;
}

const NAVY = "FF1F4E79";
const PALE = "FFDCE6F1";
const GREEN = "FFE2EFDA";
const GREY = "FFBFBFBF";

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.00"/></numFmts>
<fonts count="6">
<font><sz val="10"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><color rgb="${NAVY}"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
<font><b/><sz val="10"/><color rgb="${NAVY}"/><name val="Calibri"/></font>
<font><i/><sz val="9"/><color rgb="FF595959"/><name val="Calibri"/></font>
<font><b/><sz val="10"/><name val="Calibri"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill>
<fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${NAVY}"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${PALE}"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="${GREEN}"/></patternFill></fill>
</fills>
<borders count="2">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="${GREY}"/></left><right style="thin"><color rgb="${GREY}"/></right><top style="thin"><color rgb="${GREY}"/></top><bottom style="thin"><color rgb="${GREY}"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="9" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="0" fontId="5" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="5" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** Builds the .xlsx. Sheet names are trimmed to Excel's 31 characters. `styles`: a styles.xml to use instead of the house styles. */
export function buildStyledWorkbook(sheets: Sheet[], styles: string = STYLES): Buffer {
  const zip = new PizZip();
  const names = sheets.map((s) => esc(s.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31)));
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
  );
  zip.file(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`
  );
  zip.file(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
  );
  zip.file("xl/styles.xml", styles);
  sheets.forEach((s, i) => zip.file(`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)));
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}
