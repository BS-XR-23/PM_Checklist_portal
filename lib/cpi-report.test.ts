import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { buildCpiReportXlsx, cpiMetrics, cpiReportFileName, workingDaysBetween, type CpiReportData } from "./cpi-report";

const data: CpiReportData = {
  projectName: "Acme Portal",
  preparedBy: "Pat PM",
  reportDate: "2026-12-11T00:00:00.000Z",
  sprints: [
    {
      name: "Sprint 2",
      start: "2026-11-15T00:00:00.000Z",
      end: "2026-11-26T00:00:00.000Z",
      status: "Open",
      workingDays: 10,
      people: [{ name: "Ana", multiplier: 1.2, engagement: 1, hours: 60 }],
      tasks: [{ wbsNumber: "3", title: "Search", storyPoints: 5, pctComplete: 1, hours: 30 }],
      pv: 5,
      ev: 5,
      ac: 4.5,
    },
    {
      name: "Sprint 1",
      start: "2026-11-01T00:00:00.000Z",
      end: "2026-11-12T00:00:00.000Z",
      status: "Closed",
      workingDays: 10,
      people: [
        { name: "Ana", multiplier: 1.2, engagement: 0.5, hours: 40 },
        { name: "Ben", multiplier: 0.8, engagement: 1, hours: null },
      ],
      tasks: [
        { wbsNumber: "1", title: "Login", storyPoints: 8, pctComplete: 1, hours: 50 },
        { wbsNumber: "2", title: "Profile", storyPoints: 4, pctComplete: 0.6, hours: 20 },
      ],
      pv: 12,
      ev: 8,
      ac: 10,
    },
  ],
  wbs: [
    { wbsNumber: "1", title: "Login", storyPoints: 8, milestone: "M1", sprint: "Sprint 1", pctComplete: 1 },
    { wbsNumber: "2", title: "Profile", storyPoints: 4, milestone: null, sprint: null, pctComplete: 0.5 },
  ],
  competencies: [{ level: "Mid", multiplier: 1 }],
};

const sheet = (buf: Buffer, name: string) => XLSX.read(buf, { type: "buffer" }).Sheets[name];
const allText = (ws: XLSX.WorkSheet) =>
  Object.keys(ws)
    .filter((k) => !k.startsWith("!"))
    .map((k) => String(ws[k].v))
    .join("|");

describe("cpiMetrics", () => {
  it("gives each sprint its indices and the cumulative CPI through it (newest first)", () => {
    const [s2, s1] = cpiMetrics(data.sprints);
    expect(s1).toEqual({ cv: -2, sv: -4, cpi: 0.8, spi: 8 / 12, cumEv: 8, cumAc: 10, cumCpi: 0.8 });
    expect(s2.cpi).toBeCloseTo(5 / 4.5);
    expect(s2.cumEv).toBe(13);
    expect(s2.cumAc).toBe(14.5);
    expect(s2.cumCpi).toBeCloseTo(13 / 14.5);
  });
  it("leaves the indices empty when there's nothing to divide by", () => {
    expect(cpiMetrics([{ pv: 0, ev: 0, ac: 0 }])[0]).toMatchObject({ cpi: null, spi: null, cumCpi: null });
  });
});

describe("workingDaysBetween", () => {
  it("skips Friday and Saturday and counts both ends", () => {
    // Sun 1 Nov 2026 to Sat 14 Nov 2026: two full weeks, 10 working days.
    expect(workingDaysBetween("2026-11-01T00:00:00.000Z", "2026-11-14T00:00:00.000Z")).toBe(10);
    expect(workingDaysBetween("2026-11-06T00:00:00.000Z", "2026-11-07T00:00:00.000Z")).toBe(0);
    expect(workingDaysBetween("2026-11-05T00:00:00.000Z", "2026-11-05T00:00:00.000Z")).toBe(1);
  });
});

describe("buildCpiReportXlsx", () => {
  it("lays out one block per sprint, newest on the left, with the figures", () => {
    const ws = sheet(buildCpiReportXlsx(data, { showMultipliers: false }), "Sprint CPI");
    expect(ws.B3.v).toBe("Sprint 2 (Open)");
    expect(ws.I3.v).toBe("Sprint 1 (Closed)");
    const text = allText(ws);
    for (const l of ["PV (planned, SP)", "CPI (EV ÷ AC)", "Cumulative CPI", "Ana", "Ben", "Login", "Profile"]) expect(text).toContain(l);
    // Sprint 1's CPI = 8 ÷ 10, in its block's first column.
    const cpiRow = Object.keys(ws).find((k) => ws[k].v === "CPI (EV ÷ AC)")!.slice(1);
    expect(ws[`I${cpiRow}`].v).toBe(0.8);
    expect(ws[`B${cpiRow}`].v).toBe(1.11);
  });
  it("leaves competency multipliers out unless a Super Admin downloads it", () => {
    const plain = buildCpiReportXlsx(data, { showMultipliers: false });
    expect(allText(sheet(plain, "Sprint CPI"))).not.toContain("Multiplier");
    expect(XLSX.read(plain, { type: "buffer" }).SheetNames).toEqual(["Guide", "Sprint CPI", "WBS"]);

    const admin = buildCpiReportXlsx(data, { showMultipliers: true });
    expect(allText(sheet(admin, "Sprint CPI"))).toContain("Multiplier");
    expect(XLSX.read(admin, { type: "buffer" }).SheetNames).toEqual(["Guide", "Sprint CPI", "WBS", "Config"]);
  });
  it("lists the WBS with earned value and overall progress", () => {
    const text = allText(sheet(buildCpiReportXlsx(data, { showMultipliers: false }), "WBS"));
    expect(text).toContain("Backlog");
    expect(text).toContain("Total planned value / BAC (SP)|12");
    expect(text).toContain(String(10 / 12));
  });
  it("builds a safe file name", () => {
    expect(cpiReportFileName("Acme / Portal")).toBe("Acme_Portal_CPI_Report.xlsx");
  });
});
