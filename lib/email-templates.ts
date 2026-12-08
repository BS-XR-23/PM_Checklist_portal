// Plain, inline-styled email bodies (most mail clients ignore <style>). Pure
// functions: no DB, no env — tested in lib/email-templates.test.ts.

import { RAG_LABELS } from "@/lib/rag";
import type { StatusReportData } from "@/lib/status-report";

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function fmtDate(d: Date): string {
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function layout(title: string, inner: string, footer: string): string {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
<h1 style="font-size:18px;margin:0 0 16px">${escapeHtml(title)}</h1>
${inner}
<p style="margin:24px 0 0;font-size:12px;color:#64748b">${footer}</p>
</div></body></html>`;
}

export type DigestEntry = {
  band: "OVERDUE" | "DUE_SOON";
  contextLabel: string; // project or opportunity
  itemText: string;
  context: string; // stage / owner
  plannedDate: Date;
  href: string; // path, e.g. /projects/x/checklist/pm
};

export function digestEmail(input: { name: string; entries: DigestEntry[]; baseUrl: string; today: Date }): { subject: string; html: string; text: string } {
  const overdue = input.entries.filter((e) => e.band === "OVERDUE");
  const dueSoon = input.entries.filter((e) => e.band === "DUE_SOON");
  const subject = `PM Portal: ${overdue.length} overdue, ${dueSoon.length} due this week`;
  const settings = `${input.baseUrl}/settings`;

  const section = (label: string, colour: string, rows: DigestEntry[]) =>
    rows.length === 0
      ? ""
      : `<h2 style="font-size:14px;margin:20px 0 8px;color:${colour}">${escapeHtml(label)} (${rows.length})</h2>
<table style="width:100%;border-collapse:collapse;font-size:13px">${rows
          .map(
            (r) => `<tr><td style="padding:6px 0;border-top:1px solid #f1f5f9;vertical-align:top;width:90px;color:#64748b">${fmtDate(r.plannedDate)}</td>
<td style="padding:6px 0;border-top:1px solid #f1f5f9"><a href="${escapeHtml(input.baseUrl + r.href)}" style="color:#0f172a;text-decoration:none;font-weight:600">${escapeHtml(r.itemText)}</a><br>
<span style="color:#64748b">${escapeHtml(r.contextLabel)} · ${escapeHtml(r.context)}</span></td></tr>`
          )
          .join("")}</table>`;

  const html = layout(
    `Good morning, ${input.name.split(" ")[0] || input.name}`,
    `<p style="margin:0;font-size:14px">Here's what needs you today, ${escapeHtml(fmtDate(input.today))}.</p>
${section("Overdue", "#dc2626", overdue)}
${section("Due in the next 7 days", "#d97706", dueSoon)}
<p style="margin:20px 0 0"><a href="${escapeHtml(input.baseUrl)}/my-work" style="display:inline-block;background:#0f172a;color:#ffffff;padding:8px 14px;border-radius:6px;text-decoration:none;font-size:13px">Open My Work</a></p>`,
    `You get this because daily digests are on. <a href="${escapeHtml(settings)}" style="color:#64748b">Turn them off in Settings</a>.`
  );

  const line = (r: DigestEntry) => `- ${fmtDate(r.plannedDate)}  ${r.itemText} (${r.contextLabel} · ${r.context}) ${input.baseUrl}${r.href}`;
  const text = [
    `Here's what needs you today, ${fmtDate(input.today)}.`,
    overdue.length ? `\nOverdue (${overdue.length})\n${overdue.map(line).join("\n")}` : "",
    dueSoon.length ? `\nDue in the next 7 days (${dueSoon.length})\n${dueSoon.map(line).join("\n")}` : "",
    `\nTurn digests off: ${settings}`,
  ].join("\n");

  return { subject, html, text };
}

export function alertEmail(input: { title: string; body?: string | null; href?: string | null; projectName?: string | null; baseUrl: string }): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = `PM Portal alert: ${input.title}`;
  const link = input.href ? `${input.baseUrl}${input.href}` : `${input.baseUrl}/alerts`;
  const html = layout(
    input.title,
    `${input.projectName ? `<p style="margin:0 0 8px;font-size:13px;color:#64748b">${escapeHtml(input.projectName)}</p>` : ""}
${input.body ? `<p style="margin:0;font-size:14px">${escapeHtml(input.body)}</p>` : ""}
<p style="margin:20px 0 0"><a href="${escapeHtml(link)}" style="display:inline-block;background:#0f172a;color:#ffffff;padding:8px 14px;border-radius:6px;text-decoration:none;font-size:13px">Open in the portal</a></p>`,
    `You get alert emails because they're on. <a href="${escapeHtml(input.baseUrl)}/settings" style="color:#64748b">Change this in Settings</a>.`
  );
  const text = [input.projectName ?? "", input.title, input.body ?? "", link, `\nChange alert emails: ${input.baseUrl}/settings`].filter(Boolean).join("\n");
  return { subject, html, text };
}

/** The weekly status report email; the .docx itself goes as an attachment. */
export function statusReportEmail(input: { data: StatusReportData; href: string; baseUrl: string }): { subject: string; html: string; text: string } {
  const d = input.data;
  const period = `${fmtShort(d.period.start)} – ${fmtShort(d.period.end)}`;
  const subject = `Status report: ${d.project.name} (${period})`;
  const health = RAG_LABELS[d.rag];
  const spi = d.progress.spi == null ? "n/a" : d.progress.spi.toFixed(2);
  const html = layout(
    `${d.project.name}: status report`,
    `<p style="margin:0 0 8px;font-size:13px;color:#64748b">${escapeHtml(period)}</p>
<p style="margin:0 0 6px;font-size:14px">Health: <strong>${escapeHtml(health)}</strong> · SPI ${escapeHtml(spi)} · Checklist ${Math.round(d.progress.overallPct * 100)}%</p>
<p style="margin:0;font-size:14px">The report is attached as a Word document. Review it, add your commentary if needed, and share it with the client.</p>
<p style="margin:20px 0 0"><a href="${escapeHtml(input.href)}" style="display:inline-block;background:#0f172a;color:#ffffff;padding:8px 14px;border-radius:6px;text-decoration:none;font-size:13px">Open Reports in the portal</a></p>`,
    `You get this because you're a PM on ${escapeHtml(d.project.name)}.`
  );
  const text = [subject, `Health: ${health} · SPI ${spi}`, "The report is attached as a Word document.", input.href].join("\n");
  return { subject, html, text };
}

function fmtShort(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
