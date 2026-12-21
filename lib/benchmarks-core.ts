// Estimate benchmarks (roadmap P5.7): how long finished work really took
// against its estimate, by project type and kind of work. Pure and
// browser-safe — tested in benchmarks-core.test.ts; lib/benchmarks.ts loads
// the tasks.
//
// A story point is a man-day (8 hours), so a finished task's logged hours ÷ 8
// compare directly with its points. Raw hours only: the Effort Index weighs
// them by competency multipliers, which only a Super Admin may see.
import { manDaysFromHours } from "@/lib/calculations";

// The first match wins, so what's being done ("Test the login") comes before
// what it's about, and the general kinds come last. "Other work" is shown
// with its count, so a gap in these rules is visible.
const KINDS = [
  ["testing", "Testing & bug fixing", /\b(tests?|testing|qa|uat|regression|bugs?|bugfix(es)?|fix(es|ing)?|defects?)\b/],
  ["performance", "Performance", /\b(performance|optimi[sz]\w*|profiling|frame ?rate|fps|draw calls?|load testing)\b/],
  ["docs", "Documentation & training", /\b(documentation|document|docs|manual|user guide|training material|handover|knowledge transfer)\b/],
  ["devops", "Setup, DevOps & release", /\b(ci ?\/ ?cd|ci|devops|deploy\w*|docker|kubernetes|hosting|infrastructure|environment set ?up|project set ?up|repo(sitory)? set ?up|server set ?up|build (pipeline|server|automation)|store submission|app store|play store|releases?|monitoring)\b/],
  ["design", "UX & UI design", /\b(wireframes?|mock ?ups?|figma|ux|ui design|(design|designing)|prototypes?|storyboards?|style guide)\b/],
  ["payments", "Payments & orders", /\b(payments?|checkout|stripe|paypal|bkash|sslcommerz|cart|invoic\w*|billing|subscriptions?|refunds?|orders?)\b/],
  ["accounts", "Login & accounts", /\b(log ?in|log ?out|sign ?-?(in|up|out)|auth\w*|passwords?|otp|sso|registration|register|onboarding|profiles?|roles?|permissions?|accounts?|user management)\b/],
  ["realtime", "Multiplayer & real-time", /\b(multi ?-?player|multi ?-?user|photon|netcode|networking|networked|real ?-?time|web ?sockets?|voice chat|chat|lobby)\b/],
  ["xr", "XR interaction", /\b(hand tracking|controllers?|grab\w*|teleport\w*|locomotion|gestures?|gaze|pass ?through|(spatial )?anchors?|haptics?|interact\w*|ray ?cast\w*|plane detection|image targets?|marker|headset)\b/],
  ["art", "3D, animation & scenes", /\b(3d|modell?ing|texture\w*|rigging|rig|animat\w*|environments?|scenes?|lighting|shaders?|vfx|particles?|avatars?|characters?|assets?|blender|baking)\b/],
  ["media", "Audio & video", /\b(audio|videos?|voice ?-?overs?|narration|sounds?|music|subtitles?|streaming)\b/],
  ["integration", "Integrations & APIs", /\b(integrat\w*|apis?|webhooks?|third ?-?party|sdk|crm|erp|sync\w*)\b/],
  ["reports", "Reports & dashboards", /\b(reports?|reporting|dashboards?|analytics|charts?|exports?|statistics|kpis?|leaderboards?)\b/],
  ["notifications", "Notifications & email", /\b(notif\w*|push|emails?|sms|reminders?|alerts?)\b/],
  ["admin", "Admin & content", /\b(admin|cms|content management|back ?office|configuration|settings|master data|manage|management)\b/],
  ["data", "Data & back end", /\b(databases?|schema|migrations?|back ?-?end|servers?|crud|imports?|storage|cach\w*)\b/],
  ["screens", "Screens, forms & lists", /\b(screens?|pages?|forms?|lists?|search|filters?|views?|menus?|ui|tables?|buttons?|navigation|pop ?-?ups?|home)\b/],
  ["other", "Other work", /(?:)/],
] as const;

export type WorkKind = (typeof KINDS)[number][0];
export const WORK_KIND_LABELS = Object.fromEntries(KINDS.map(([key, label]) => [key, label])) as Record<WorkKind, string>;

/** The kind of work a task title describes. */
export function workKind(title: string): WorkKind {
  const t = title.toLowerCase().replace(/[_]+/g, " ");
  return (KINDS.find(([, , re]) => re.test(t)) as (typeof KINDS)[number])[0];
}

/** Fewer finished tasks than this says more about those tasks than about the next one. */
export const MIN_TASKS = 5;
/** Ten times over or under is a typing mistake (days entered as hours), not a benchmark. */
const MAX_RATIO = 10;

export type FinishedTask = { projectId: string; projectType: string | null; clientId: string | null; title: string; points: number; hours: number };
export type ClosedSprint = { projectType: string | null; clientId: string | null; planned: number; earned: number };

export type Benchmark = {
  tasks: number;
  projects: number;
  estimatedDays: number;
  actualDays: number;
  /** Actual ÷ estimated days, all tasks together: 1.3 = took 30% longer. */
  ratio: number;
  /** The middle half of the tasks' actual days, and the middle one. */
  days: { low: number; typical: number; high: number };
};

export type Benchmarks = {
  all: Benchmark | null;
  byType: Record<string, Benchmark>;
  byKind: Partial<Record<WorkKind, Benchmark>>;
  /** "VR|payments" */
  byTypeAndKind: Record<string, Benchmark>;
  /** Earned ÷ committed points over closed sprints, by project type ("ALL" for every type). */
  spi: Record<string, { spi: number; sprints: number }>;
  /** Tasks measured, whatever group they fell in. */
  measured: number;
  /** Left out as typing mistakes. */
  leftOut: number;
  /** Finished, but no hours logged, so there's nothing to compare. */
  noHours: number;
};

const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

function quantile(sorted: number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const i = Math.floor(at);
  return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (at - i);
}

function measure(tasks: FinishedTask[]): Benchmark | null {
  if (tasks.length < MIN_TASKS) return null;
  const estimated = tasks.reduce((s, t) => s + t.points, 0);
  const days = tasks.map((t) => manDaysFromHours(t.hours)).sort((a, b) => a - b);
  const actual = days.reduce((s, d) => s + d, 0);
  return {
    tasks: tasks.length,
    projects: new Set(tasks.map((t) => t.projectId)).size,
    estimatedDays: r1(estimated),
    actualDays: r1(actual),
    ratio: r2(actual / estimated),
    days: { low: r1(quantile(days, 0.25)), typical: r1(quantile(days, 0.5)), high: r1(quantile(days, 0.75)) },
  };
}

function groups<T>(rows: T[], key: (r: T) => string | null): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (k === null) continue;
    const list = map.get(k);
    if (list) list.push(r);
    else map.set(k, [r]);
  }
  return map;
}

function measureEach(tasks: FinishedTask[], key: (t: FinishedTask) => string | null): Record<string, Benchmark> {
  const out: Record<string, Benchmark> = {};
  groups(tasks, key).forEach((list, k) => {
    const b = measure(list);
    if (b) out[k] = b;
  });
  return out;
}

function spiOf(sprints: ClosedSprint[]): { spi: number; sprints: number } | null {
  const planned = sprints.reduce((s, x) => s + x.planned, 0);
  return planned > 0 ? { spi: r2(sprints.reduce((s, x) => s + x.earned, 0) / planned), sprints: sprints.length } : null;
}

const usable = (t: FinishedTask) => {
  const ratio = manDaysFromHours(t.hours) / t.points;
  return ratio <= MAX_RATIO && ratio >= 1 / MAX_RATIO;
};

export function buildBenchmarks(finished: FinishedTask[], sprints: ClosedSprint[]): Benchmarks {
  const estimated = finished.filter((t) => t.points > 0);
  const logged = estimated.filter((t) => t.hours > 0);
  const tasks = logged.filter(usable);
  const kinds = new Map(tasks.map((t) => [t, workKind(t.title)] as const));
  const spi: Benchmarks["spi"] = {};
  const everySprint = spiOf(sprints);
  if (everySprint) spi.ALL = everySprint;
  groups(sprints, (s) => s.projectType).forEach((list, type) => {
    const s = spiOf(list);
    if (s) spi[type] = s;
  });
  return {
    all: measure(tasks),
    byType: measureEach(tasks, (t) => t.projectType),
    byKind: measureEach(tasks, (t) => kinds.get(t)!),
    byTypeAndKind: measureEach(tasks, (t) => (t.projectType ? `${t.projectType}|${kinds.get(t)}` : null)),
    spi,
    measured: tasks.length,
    leftOut: logged.length - tasks.length,
    noHours: estimated.length - logged.length,
  };
}

/** One client's own record, when there's enough of it. */
export function clientBenchmark(finished: FinishedTask[], sprints: ClosedSprint[], clientId: string): { benchmark: Benchmark; spi: number | null } | null {
  const benchmark = measure(finished.filter((t) => t.clientId === clientId && t.points > 0 && t.hours > 0 && usable(t)));
  return benchmark && { benchmark, spi: spiOf(sprints.filter((s) => s.clientId === clientId))?.spi ?? null };
}

/** The record for a whole estimate: this project type's, else every type's. */
export function typeBenchmark(b: Benchmarks, type: string | null): { benchmark: Benchmark; sameType: boolean } | null {
  const own = type ? b.byType[type] : undefined;
  if (own) return { benchmark: own, sameType: true };
  return b.all && { benchmark: b.all, sameType: false };
}

/** "1.3× the estimate" */
export const ratioText = (ratio: number) => (ratio >= 0.95 && ratio <= 1.05 ? "about the estimate" : `${r2(ratio)}× the estimate`);

export const daysRange = (d: Benchmark["days"]) => (d.low === d.high ? `${d.low}` : `${d.low}–${d.high}`);
