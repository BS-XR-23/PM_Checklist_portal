import type { AccessLevel, PresalesForecastCategory, PresalesStage, ProjectAccessRole } from "@prisma/client";
import type { ItemStatus } from "@/lib/constants";
import type { WorkSource } from "@/lib/my-work";

// Semantic tones (tailwind.config.ts): every status, severity and approval
// pill below is built from these, so a color means the same on every page.
//   neutral: not started, not applicable, low priority, nothing yet
//   brand:   work in progress / active (also actions and selection)
//   good:    done, passed, approved, healthy
//   warn:    needs watching or waiting on someone (at risk, due, pending)
//   risk:    gone wrong (delayed, failed, rejected, high)
//   riskStrong: stopped or critical (blocked, critical, extreme): solid red
// Each tone has four colors:
//   bg + text: a pill (text on bg passes 4.5:1)
//   solid:     a swatch on white: dots, bars, chart slices, borders
//   ink:       text or a figure on white, without a pill (passes 4.5:1)
// Hex because these feed inline styles; the values are Tailwind's
// slate/blue/emerald/amber/red shades.
export const TONE = {
  neutral: { bg: "#F1F5F9", text: "#475569", solid: "#94A3B8", ink: "#475569" }, // slate-100 / 600 / 400
  muted: { bg: "#F8FAFC", text: "#64748B", solid: "#CBD5E1", ink: "#64748B" }, // slate-50 / 500 / 300
  brand: { bg: "#DBEAFE", text: "#1D4ED8", solid: "#3B82F6", ink: "#1D4ED8" }, // blue-100 / 700 / 500
  good: { bg: "#D1FAE5", text: "#065F46", solid: "#10B981", ink: "#047857" }, // emerald-100 / 800 / 500 / 700
  warn: { bg: "#FEF3C7", text: "#92400E", solid: "#F59E0B", ink: "#B45309" }, // amber-100 / 800 / 500 / 700
  risk: { bg: "#FEE2E2", text: "#991B1B", solid: "#EF4444", ink: "#B91C1C" }, // red-100 / 800 / 500 / 700
  riskStrong: { bg: "#DC2626", text: "#FFFFFF", solid: "#DC2626", ink: "#B91C1C" }, // red-600 / white / 600 / 700
} as const;
export type Tone = keyof typeof TONE;

/** A color entry: a pill (bg + text), a swatch on white (solid) and text on white (ink). */
export type Swatch = { bg: string; text: string; solid: string; ink: string; label: string };

const tone = (t: Tone): Omit<Swatch, "label"> => ({ ...TONE[t] });
const labeled = (t: Tone, label: string): Swatch => ({ ...tone(t), label });

export const STATUS_COLORS: Record<ItemStatus, Swatch> = {
  NOT_STARTED: labeled("neutral", "Not Started"),
  IN_PROGRESS: labeled("brand", "In Progress"),
  COMPLETED: labeled("good", "Completed"),
  AT_RISK: labeled("warn", "At Risk"),
  DELAYED: labeled("risk", "Delayed"),
  BLOCKED: labeled("riskStrong", "Blocked"),
  // Not from the original spreadsheet: an item genuinely out of scope for a
  // specific project (e.g. a 3D-only step on a 2D project) is excluded from
  // that project's completion % without disappearing from the fixed
  // template. Paler than Not Started.
  NOT_APPLICABLE: labeled("muted", "Not Applicable"),
};

export const STATUS_ORDER: ItemStatus[] = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "AT_RISK",
  "DELAYED",
  "BLOCKED",
];

// Risk Register score: <=2 Low, 3-4 Medium, >=6 High.
export const RISK_SEVERITY_COLORS = {
  low: labeled("good", "Low"),
  medium: labeled("warn", "Medium"),
  high: labeled("risk", "High"),
};

export function riskScoreSeverity(score: number): keyof typeof RISK_SEVERITY_COLORS {
  if (score >= 6) return "high";
  if (score >= 3) return "medium";
  return "low";
}

// UAT case status pills — pass/fail/blocked semantics don't map onto the
// ItemStatus done/not-done vocabulary, so this is a dedicated map rather
// than reusing STATUS_COLORS.
export const UAT_CASE_STATUS_COLORS: Record<string, { bg: string; text: string; label: string }> = {
  NOT_STARTED: labeled("neutral", "Not Started"),
  IN_PROGRESS: labeled("brand", "In Progress"),
  PASSED: labeled("good", "Passed"),
  FAILED: labeled("risk", "Failed"),
  BLOCKED: labeled("riskStrong", "Blocked"),
};

// Severity / priority ramps: Low is neutral (low priority isn't "good"),
// then warn, risk, and solid red for the top tier.
const SEVERITY_4 = { low: tone("neutral"), medium: tone("warn"), high: tone("risk"), top: tone("riskStrong") };

// UAT defect severity pills, with a Critical tier above High (defects,
// unlike risks, can be launch-blocking).
export const UAT_DEFECT_SEVERITY_COLORS: Record<string, { bg: string; text: string }> = {
  Low: SEVERITY_4.low,
  Medium: SEVERITY_4.medium,
  High: SEVERITY_4.high,
  Critical: SEVERITY_4.top,
};

export const UAT_DEFECT_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Open: tone("risk"),
  "In Progress": tone("brand"),
  Fixed: tone("warn"), // waiting on a retest
  Retest: tone("warn"),
  Closed: tone("good"),
  Rejected: tone("neutral"),
};

// Release deployment/approval status pills.
export const RELEASE_DEPLOYMENT_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Planned: tone("neutral"),
  "In Progress": tone("brand"),
  Deployed: tone("good"),
  "Rolled Back": tone("risk"),
  Failed: tone("riskStrong"),
};

export const RELEASE_APPROVAL_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Pending: tone("warn"),
  Approved: tone("good"),
  Rejected: tone("risk"),
};

// Dependency Tracker priority/status pills, with an "Extreme" tier above High.
export const DEPENDENCY_PRIORITY_COLORS = {
  Low: SEVERITY_4.low,
  Medium: SEVERITY_4.medium,
  High: SEVERITY_4.high,
  Extreme: SEVERITY_4.top,
};

export const DEPENDENCY_STATUS_COLORS = {
  Due: tone("warn"),
  Done: tone("good"),
  Blocked: tone("risk"),
};

// Reminders page — one tag color per ReminderItem source (lib/notifications.ts),
// so a mixed list of checklist/action-item/presales rows reads at a glance.
export const REMINDER_SOURCE_STYLE = {
  CHECKLIST: { bg: "#DBEAFE", text: "#1D4ED8", label: "Checklist" },
  ACTION_ITEM: { bg: "#EDE9FE", text: "#6D28D9", label: "Action Item" },
  DEPENDENCY: { bg: "#FFEDD5", text: "#9A3412", label: "Dependency" },
  PRESALES_OPPORTUNITY: { bg: "#FEF3C7", text: "#92400E", label: "Presales" },
  PRESALES_ACTION_ITEM: { bg: "#FEF3C7", text: "#92400E", label: "Presales Action" },
  PRESALES_STALE: { bg: "#FFE4E6", text: "#9F1239", label: "Presales Stale" },
};

/** The My Work day page: the reminders plus the steps waiting for someone (lib/my-day-core.ts). */
export const WORK_SOURCE_STYLE: Record<WorkSource, { bg: string; text: string; label: string }> = {
  ...REMINDER_SOURCE_STYLE,
  CR_SIGNOFF: { bg: "#E0E7FF", text: "#3730A3", label: "Client sign-off" },
  MILESTONE_SIGNOFF: { bg: "#E0E7FF", text: "#3730A3", label: "Client sign-off" },
  UAT_SIGNOFF: { bg: "#E0E7FF", text: "#3730A3", label: "Client sign-off" },
  CR_DECISION: { bg: "#DCFCE7", text: "#166534", label: "Approval" },
  RELEASE_APPROVAL: { bg: "#DCFCE7", text: "#166534", label: "Approval" },
  CR_WBS: { bg: "#DBEAFE", text: "#1D4ED8", label: "Change request" },
  UAT_REJECTED: { bg: "#FFE4E6", text: "#9F1239", label: "UAT rejected" },
  ESCALATION: { bg: "#FFE4E6", text: "#9F1239", label: "Escalation" },
};

// Presales pipeline: a one-hue ramp, paler to stronger blue as a deal moves
// on. Further along isn't "worse", so it never uses warn or risk colors.
export const PRESALES_STAGE_COLORS: Record<PresalesStage, Swatch> = {
  LEAD: labeled("neutral", "Lead"),
  QUALIFYING: { bg: "#EFF6FF", text: "#1D4ED8", solid: "#93C5FD", ink: "#1D4ED8", label: "Qualifying" }, // blue-50 / 700 / 300
  PROPOSAL: labeled("brand", "Proposal"),
  NEGOTIATION: { bg: "#2563EB", text: "#FFFFFF", solid: "#2563EB", ink: "#1E40AF", label: "Negotiation" }, // blue-600 / white / 600 / 800
};

// The deal owner's manual override on top of stage-derived win probability.
export const FORECAST_CATEGORY_COLORS: Record<PresalesForecastCategory, { bg: string; text: string; label: string }> = {
  COMMIT: labeled("good", "Likely to Win"),
  BEST_CASE: labeled("warn", "Possible"),
  PIPELINE: labeled("neutral", "Long Shot"),
};

// Portfolio "Needs Management Attention" issue chips — a 4-tier severity
// scale (distinct from the 3-tier Risk Register probability/impact scale
// above), since a single project's attention card mixes several kinds of
// issues that aren't all equally urgent.
export const ATTENTION_SEVERITY_COLORS = {
  Critical: SEVERITY_4.top,
  High: SEVERITY_4.high,
  Medium: SEVERITY_4.medium,
  Low: SEVERITY_4.low,
};

// Budget Tracker H9:I28 CF: <1.0 unfavorable, >=1.0 favorable — the >=1.0
// cutoff for "favorable" (green) is unchanged from that spec. Below 1.0, the
// spreadsheet's flat "unfavorable" is split into two: a value close to 1.0
// (>=0.85) is genuinely different at a glance from one that's badly off, so
// it gets its own "near" amber band rather than reading as equally alarming.
export const INDEX_BAND_COLORS = {
  favorable: labeled("good", "On Track"),
  near: labeled("warn", "Watch"),
  unfavorable: labeled("risk", "Off Track"),
};

export function indexBand(value: number): keyof typeof INDEX_BAND_COLORS {
  if (value >= 1) return "favorable";
  if (value >= 0.85) return "near";
  return "unfavorable";
}

// Actual Date slipped past Planned Date flag (G column CF), non-blocking.
export const SLIPPED_FLAG_COLOR = "#B91C1C"; // red-700, the risk text color

// Deterministic per-person avatar color — same name always gets the same
// color (stable across reloads/pagination), spread across a fixed palette
// rather than tied to any role/group, since People (unlike Users) isn't
// organized into role sections.
const AVATAR_PALETTE = ["#2563EB", "#7C3AED", "#059669", "#D97706", "#DC2626", "#0891B2", "#4F46E5", "#65A30D"];

export function avatarColorFromString(s: string): string {
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

// Same deterministic-hash approach as the avatar palette, but for freeform
// tag/category text (e.g. Risk Register's Category field) rendered as a
// pastel pill — pick a stable {bg, text} pair by name, not tied to meaning.
const TAG_PALETTE: { bg: string; text: string }[] = [
  { bg: "#EDE9FE", text: "#6D28D9" }, // violet
  { bg: "#FEF3C7", text: "#92400E" }, // amber
  { bg: "#DBEAFE", text: "#1D4ED8" }, // blue
  { bg: "#FCE7F3", text: "#9D174D" }, // pink
  { bg: "#E0E7FF", text: "#4338CA" }, // indigo
  { bg: "#D1FAE5", text: "#065F46" }, // emerald
  { bg: "#FFE4E6", text: "#9F1239" }, // rose
  { bg: "#CFFAFE", text: "#155E75" }, // cyan
];

export function tagPillStyle(s: string): { bg: string; text: string } {
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return TAG_PALETTE[hash % TAG_PALETTE.length];
}

// Team Access permission grid — AccessLevel is an ordinal scale (more
// capability moving right), so this ramps in "weight" rather than using
// unrelated categorical hues: gray (nothing) -> amber (partial) -> blue
// (full read) -> green (full read/write, the most trusted grant), from the
// shared tones above.
export const ACCESS_LEVEL_COLORS: Record<AccessLevel, { bg: string; text: string; label: string }> = {
  NONE: labeled("neutral", "No Access"),
  READ_LIMITED: labeled("warn", "Read Limited"),
  READ_FULL: labeled("brand", "Read Full"),
  WRITE: labeled("good", "Write"),
};

// Project role pills on the Team tab — PM/Tech Lead/Member/Viewer is a fixed
// set (unlike the freeform tags tagPillStyle() hashes), so it gets deliberate
// colors instead of an arbitrary hash. Viewer matches the Guest level's
// colour on Portal accounts, since Guests are always Viewers.
export const ACCESS_ROLE_COLORS: Record<ProjectAccessRole, { bg: string; text: string }> = {
  PM: { bg: "#D1FAE5", text: "#065F46" },
  TECH_LEAD: { bg: "#EDE9FE", text: "#5B21B6" },
  MEMBER: { bg: "#E0F2FE", text: "#075985" },
  VIEWER: { bg: "#E0E7FF", text: "#4338CA" },
};

// Audit Log action pills — one color per verb, purely categorical rather
// than a severity ramp: an "update" isn't a lesser risk than a "create", so
// this doesn't reuse the traffic-light palettes above. "delete" still reads
// as rose/attention-grabbing since it's irreversible, not because it's
// "more severe" on some shared scale with Risk/Dependency severity.
export const AUDIT_ACTION_COLORS: Record<string, { bg: string; text: string }> = {
  create: { bg: "#D1FAE5", text: "#065F46" },
  update: { bg: "#DBEAFE", text: "#1D4ED8" },
  delete: tone("risk"),
  override: { bg: "#FEF3C7", text: "#92400E" },
  role_change: { bg: "#EDE9FE", text: "#6D28D9" },
};
// `action` is a free string (new call sites can introduce new verbs without
// a schema change) — anything not in the map above falls back to this
// instead of rendering unstyled.
export const DEFAULT_AUDIT_ACTION_COLOR = tone("neutral");

/** A portal account's extra ticks, one category colour each (Portal accounts list, an account's access page). */
export const TICK_PILL = {
  presalesAccess: "bg-violet-50 text-violet-700",
  viewAllProjects: "bg-cyan-50 text-cyan-700",
  seesMoney: "bg-teal-50 text-teal-700",
} as const;
