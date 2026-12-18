// "Create presales lead" from a change request or a closed project (roadmap
// P2.5): what the new-deal form starts with. Pure, so it's unit-tested; the
// page loads the source and checks who may use it (presales-lead-source-server.ts).
import type { PresalesSource } from "@prisma/client";
import { crAmount } from "@/lib/calculations";
import { formatMoney } from "@/lib/format";

const NAME_MAX = 200;

export type LeadPrefill = {
  name: string;
  client: string;
  description: string;
  /** USD: CR rates are entered in USD like the rest of a project's money. */
  estimatedValue: number | null;
  source: PresalesSource;
  practiceArea: string;
  technology: string;
  industry: string;
  dealOwnerPersonId: string;
};

export type SourceProject = {
  name: string;
  client: string | null;
  practiceArea: string | null;
  technology: string | null;
  /** The client record's industry, when the project has one. */
  industry: string | null;
  /** The project PM's person record, to own the deal by default. */
  pmPersonId: string | null;
};

export type SourceChangeRequest = {
  crCode: string;
  title: string;
  description: string | null;
  manDaysPlanned: number | null;
  billableManDays: number | null;
  rate: number | null;
  timelineImpact: string | null;
};

const cap = (s: string) => (s.length > NAME_MAX ? `${s.slice(0, NAME_MAX - 1).trimEnd()}…` : s);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function fromProject(p: SourceProject): Omit<LeadPrefill, "name" | "description" | "estimatedValue"> {
  return {
    client: p.client ?? "",
    // Work for a client we already deliver to.
    source: "EXISTING_CLIENT",
    practiceArea: p.practiceArea ?? "",
    technology: p.technology ?? "",
    industry: p.industry ?? "",
    dealOwnerPersonId: p.pmPersonId ?? "",
  };
}

/**
 * A lead from a change request: named after the project and the CR, valued
 * at the CR's amount (billable man-days × rate, or the planned man-days while
 * nothing is billable yet), with the CR's description and estimate as context.
 */
export function leadFromChangeRequest(project: SourceProject, cr: SourceChangeRequest): LeadPrefill {
  const billable = crAmount(cr.billableManDays, cr.rate);
  const planned = crAmount(cr.manDaysPlanned, cr.rate);
  const estimate = [
    cr.manDaysPlanned != null && `${plural(cr.manDaysPlanned, "man-day")} planned`,
    cr.billableManDays != null && `${cr.billableManDays} billable`,
    cr.rate != null && `at ${formatMoney(cr.rate)} a man-day`,
  ].filter(Boolean);
  const context = [
    `From ${cr.crCode} "${cr.title}" on ${project.name}.`,
    estimate.length ? `Estimate: ${estimate.join(", ")}.` : null,
    cr.timelineImpact ? `Timeline: ${cr.timelineImpact}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return {
    ...fromProject(project),
    name: cap(`${project.name}: ${cr.title}`),
    description: [cr.description?.trim(), context].filter(Boolean).join("\n\n"),
    estimatedValue: billable ?? planned,
  };
}

/** A follow-on lead from a closed project: same client and practice, the closing summary as context, no value yet. */
export function leadFromProject(project: SourceProject, closingSummary: string | null): LeadPrefill {
  return {
    ...fromProject(project),
    name: cap(`${project.name}: follow-on`),
    description: [`Follow-on from ${project.name}.`, closingSummary?.trim() ? `How it went: ${closingSummary.trim()}` : null].filter(Boolean).join("\n\n"),
    estimatedValue: null,
  };
}
