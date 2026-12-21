import type { AccessLevel, PresalesForecastCategory, PresalesStage, Role } from "@prisma/client";
import type { ItemStatus } from "@/lib/constants";
import type { WorkSource } from "@/lib/my-work";

// Exact hex values taken from the conditional-formatting `dxf` rules in
// PM_Checklist_Tracker.xlsx (PM Checklist / DevOps Checklist H column).
export const STATUS_COLORS: Record<ItemStatus, { bg: string; text: string; label: string }> = {
  NOT_STARTED: { bg: "#D9D9D9", text: "#3F3F3F", label: "Not Started" },
  IN_PROGRESS: { bg: "#FFE699", text: "#7A5B00", label: "In Progress" },
  COMPLETED: { bg: "#C6E0B4", text: "#2C5F2D", label: "Completed" },
  AT_RISK: { bg: "#FFD966", text: "#7A5B00", label: "At Risk" },
  DELAYED: { bg: "#F4B183", text: "#8A3B00", label: "Delayed" },
  BLOCKED: { bg: "#FF7C80", text: "#7A0000", label: "Blocked" },
  // Not from the spreadsheet — added so an item genuinely out of scope for a
  // specific project (e.g. a 3D-only step on a 2D project) can be excluded
  // from that project's completion % without disappearing from the fixed
  // template. Neutral gray, matching the "Custom" item badge's color.
  NOT_APPLICABLE: { bg: "#E2E8F0", text: "#475569", label: "Not Applicable" },
};

export const STATUS_ORDER: ItemStatus[] = [
  "NOT_STARTED",
  "IN_PROGRESS",
  "COMPLETED",
  "AT_RISK",
  "DELAYED",
  "BLOCKED",
];

// Risk Register `G` column CF: <=2 Low, 3-4 Medium, >=6 High.
export const RISK_SEVERITY_COLORS = {
  low: { bg: "#C6E0B4", text: "#2C5F2D", label: "Low" },
  medium: { bg: "#FFE699", text: "#7A5B00", label: "Medium" },
  high: { bg: "#FF7C80", text: "#7A0000", label: "High" },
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
  NOT_STARTED: { bg: "#D9D9D9", text: "#3F3F3F", label: "Not Started" },
  IN_PROGRESS: { bg: "#FFE699", text: "#7A5B00", label: "In Progress" },
  PASSED: { bg: "#C6E0B4", text: "#2C5F2D", label: "Passed" },
  FAILED: { bg: "#FF7C80", text: "#7A0000", label: "Failed" },
  BLOCKED: { bg: "#F4B183", text: "#8A3B00", label: "Blocked" },
};

// UAT defect severity pills — same 4-tier idea as RISK_SEVERITY_COLORS,
// extended with a Critical tier above High (defects, unlike risks, can be
// launch-blocking).
export const UAT_DEFECT_SEVERITY_COLORS: Record<string, { bg: string; text: string }> = {
  Low: { bg: "#C6E0B4", text: "#2C5F2D" },
  Medium: { bg: "#FFE699", text: "#7A5B00" },
  High: { bg: "#F4B183", text: "#8A3B00" },
  Critical: { bg: "#FF7C80", text: "#7A0000" },
};

export const UAT_DEFECT_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Open: { bg: "#FF7C80", text: "#7A0000" },
  "In Progress": { bg: "#FFE699", text: "#7A5B00" },
  Fixed: { bg: "#DBEAFE", text: "#1D4ED8" },
  Retest: { bg: "#EDE9FE", text: "#6D28D9" },
  Closed: { bg: "#C6E0B4", text: "#2C5F2D" },
  Rejected: { bg: "#E2E8F0", text: "#475569" },
};

// Release deployment/approval status pills.
export const RELEASE_DEPLOYMENT_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Planned: { bg: "#D9D9D9", text: "#3F3F3F" },
  "In Progress": { bg: "#FFE699", text: "#7A5B00" },
  Deployed: { bg: "#C6E0B4", text: "#2C5F2D" },
  "Rolled Back": { bg: "#F4B183", text: "#8A3B00" },
  Failed: { bg: "#FF7C80", text: "#7A0000" },
};

export const RELEASE_APPROVAL_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  Pending: { bg: "#FFE699", text: "#7A5B00" },
  Approved: { bg: "#C6E0B4", text: "#2C5F2D" },
  Rejected: { bg: "#FF7C80", text: "#7A0000" },
};

// Dependency Tracker priority/status pills — same traffic-light idea as
// Risk severity, extended with an "Extreme" tier above High.
export const DEPENDENCY_PRIORITY_COLORS = {
  Low: { bg: "#C6E0B4", text: "#2C5F2D" },
  Medium: { bg: "#FFE699", text: "#7A5B00" },
  High: { bg: "#F4B183", text: "#8A3B00" },
  Extreme: { bg: "#FF7C80", text: "#7A0000" },
};

export const DEPENDENCY_STATUS_COLORS = {
  Due: { bg: "#FFE699", text: "#7A5B00" },
  Done: { bg: "#C6E0B4", text: "#2C5F2D" },
  Blocked: { bg: "#FF7C80", text: "#7A0000" },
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

// Presales pipeline — ramps cool (early, low-commitment) to warm (late,
// high-commitment), independent of RAG/risk semantics: further along the
// pipeline isn't "worse," so this doesn't reuse the green/amber/red palette.
export const PRESALES_STAGE_COLORS: Record<PresalesStage, { bg: string; text: string; label: string }> = {
  LEAD: { bg: "#E0E7FF", text: "#4338CA", label: "Lead" },
  QUALIFYING: { bg: "#DBEAFE", text: "#1D4ED8", label: "Qualifying" },
  PROPOSAL: { bg: "#FEF3C7", text: "#92400E", label: "Proposal" },
  NEGOTIATION: { bg: "#FFE4E6", text: "#9F1239", label: "Negotiation" },
};

// The deal owner's manual override on top of stage-derived win probability.
export const FORECAST_CATEGORY_COLORS: Record<PresalesForecastCategory, { bg: string; text: string; label: string }> = {
  COMMIT: { bg: "#C6E0B4", text: "#2C5F2D", label: "Likely to Win" },
  BEST_CASE: { bg: "#FFE699", text: "#7A5B00", label: "Possible" },
  PIPELINE: { bg: "#E2E8F0", text: "#475569", label: "Long Shot" },
};

// Portfolio "Needs Management Attention" issue chips — a 4-tier severity
// scale (distinct from the 3-tier Risk Register probability/impact scale
// above), since a single project's attention card mixes several kinds of
// issues that aren't all equally urgent.
export const ATTENTION_SEVERITY_COLORS = {
  Critical: { bg: "#FF7C80", text: "#7A0000" },
  High: { bg: "#F4B183", text: "#8A3B00" },
  Medium: { bg: "#FFE699", text: "#7A5B00" },
  Low: { bg: "#E2E8F0", text: "#475569" },
};

// Budget Tracker H9:I28 CF: <1.0 unfavorable, >=1.0 favorable — the >=1.0
// cutoff for "favorable" (green) is unchanged from that spec. Below 1.0, the
// spreadsheet's flat "unfavorable" is split into two: a value close to 1.0
// (>=0.85) is genuinely different at a glance from one that's badly off, so
// it gets its own "near" amber band rather than reading as equally alarming.
export const INDEX_BAND_COLORS = {
  favorable: { bg: "#E6F4EC", text: "#00713C", label: "On Track" },
  near: { bg: "#FEF3C7", text: "#92400E", label: "Watch" },
  unfavorable: { bg: "#FBE9E9", text: "#C00000", label: "Off Track" },
};

export function indexBand(value: number): keyof typeof INDEX_BAND_COLORS {
  if (value >= 1) return "favorable";
  if (value >= 0.85) return "near";
  return "unfavorable";
}

// Actual Date slipped past Planned Date flag (G column CF), non-blocking.
export const SLIPPED_FLAG_COLOR = "#C00000";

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
// (full read) -> green (full read/write, the most trusted grant). Reuses
// the exact hex values already established for Not Started/In Progress/
// Checklist-tag/Completed elsewhere, rather than inventing a new palette.
export const ACCESS_LEVEL_COLORS: Record<AccessLevel, { bg: string; text: string; label: string }> = {
  NONE: { bg: "#E2E8F0", text: "#475569", label: "No Access" },
  READ_LIMITED: { bg: "#FFE699", text: "#7A5B00", label: "Read Limited" },
  READ_FULL: { bg: "#DBEAFE", text: "#1D4ED8", label: "Read Full" },
  WRITE: { bg: "#C6E0B4", text: "#2C5F2D", label: "Write" },
};

// Team Access role pills — PM/Team member/Client/Guest is a fixed set (unlike
// the freeform tags tagPillStyle() hashes), so it gets deliberate colors
// matching the same roles' avatar colors on the Users admin page instead of
// an arbitrary hash — the same role reads as the same color everywhere.
export const MEMBERSHIP_ROLE_COLORS: Partial<Record<Role, { bg: string; text: string }>> = {
  PM: { bg: "#D1FAE5", text: "#065F46" },
  CLIENT: { bg: "#FEF3C7", text: "#92400E" },
  LIMITED: { bg: "#E0E7FF", text: "#4338CA" },
  TEAM_MEMBER: { bg: "#E0F2FE", text: "#075985" },
};

// Audit Log action pills — one color per verb, purely categorical rather
// than a severity ramp: an "update" isn't a lesser risk than a "create", so
// this doesn't reuse the traffic-light palettes above. "delete" still reads
// as rose/attention-grabbing since it's irreversible, not because it's
// "more severe" on some shared scale with Risk/Dependency severity.
export const AUDIT_ACTION_COLORS: Record<string, { bg: string; text: string }> = {
  create: { bg: "#D1FAE5", text: "#065F46" },
  update: { bg: "#DBEAFE", text: "#1D4ED8" },
  delete: { bg: "#FFE4E6", text: "#9F1239" },
  override: { bg: "#FEF3C7", text: "#92400E" },
  role_change: { bg: "#EDE9FE", text: "#6D28D9" },
};
// `action` is a free string (new call sites can introduce new verbs without
// a schema change) — anything not in the map above falls back to this
// instead of rendering unstyled.
export const DEFAULT_AUDIT_ACTION_COLOR = { bg: "#E2E8F0", text: "#475569" };
