import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { poolSettings } from "@/lib/db-pool";
import { fileStorageBucket, storedFileCounts } from "@/lib/file-storage";
import { requireUser } from "@/lib/rbac";
import { JOBS, jobTimeZone } from "@/lib/jobs/runner";
import { describeSchedule } from "@/lib/jobs/clock";
import { emailFrom, isEmailConfigured } from "@/lib/email";
import { aiAssistantEnabled } from "@/lib/ai-access";
import { buildInfo } from "@/lib/build-info";
import { errorTrackingHost } from "@/lib/error-tracking-core";
import { WORKER_HEARTBEAT_KEY, parseHeartbeat, schedulerStatus } from "@/lib/jobs/worker-status";
import { RunJobButton, TestEmailButton, TestErrorButton } from "./job-buttons";
import { SettingsSection } from "../settings-section";
import { can } from "@/lib/access-core";
import clsx from "clsx";
import { TonePill, type PillTone } from "@/components/ui/dashboard";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  SUCCESS: "bg-good-50 text-good-700",
  FAILED: "bg-risk-50 text-risk-700",
  RUNNING: "bg-brand-50 text-brand-700",
};

export default async function JobsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) redirect("/settings");

  const [runs, workerRow, files] = await Promise.all([
    prisma.jobRun.findMany({ orderBy: { startedAt: "desc" }, take: 100 }),
    prisma.appSetting.findUnique({ where: { key: WORKER_HEARTBEAT_KEY } }),
    storedFileCounts(),
  ]);
  const emailOn = isEmailConfigured();
  const aiOn = aiAssistantEnabled();
  const errorHost = errorTrackingHost();
  const build = buildInfo();
  const fmt = (d: Date) => d.toLocaleString("en-US", { timeZone: jobTimeZone(), day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const now = new Date();
  const ago = (d: Date) => {
    const s = Math.max(0, Math.round((now.getTime() - d.getTime()) / 1000));
    return s < 90 ? `${s} s ago` : s < 90 * 60 ? `${Math.round(s / 60)} min ago` : `on ${fmt(d)}`;
  };
  const scheduler = schedulerStatus({
    webJobsEnabled: process.env.JOBS_ENABLED === "true",
    webCommit: build.commit,
    heartbeat: parseHeartbeat(workerRow?.value),
    heartbeatAt: workerRow?.updatedAt ?? null,
    now,
    ago,
  });
  const schedulerTone = ({ ok: "good", warn: "warn", bad: "risk" } as const)[scheduler.tone];

  return (
    <SettingsSection title="Jobs & Email" description="Background jobs that keep alerts and digests going, the email set-up they use, and what this server runs.">
      <section className="grid gap-4 sm:grid-cols-2">
        <StatusCard title="Scheduler" on={scheduler.headline.startsWith("On")} tone={schedulerTone} text={scheduler.headline}>
          {scheduler.notes.map((n) => (
            <p key={n} className="text-xs text-slate-500">
              {n}
            </p>
          ))}
          <p className="text-xs text-slate-400">Times are in {jobTimeZone()}.</p>
        </StatusCard>
        <StatusCard
          title="Email"
          on={emailOn}
          offTone="warn"
          text={emailOn ? `Sending from ${emailFrom()}.` : "Set SMTP_HOST (plus SMTP_USER, SMTP_PASS, EMAIL_FROM) to send email. Alerts still show in the portal."}
        >
          <TestEmailButton />
        </StatusCard>
        <StatusCard
          title="AI assistant (experimental)"
          on={aiOn}
          text={
            aiOn
              ? "Super Admin and each project's PM see the AI assistant tab and the AI tools."
              : "Nobody sees the AI tools. To turn it on, add AI_ASSISTANT_ENABLED=true to the server's .env and restart the app (pm2 restart <app> --update-env)."
          }
        >
          <p className="text-xs text-slate-400">The model runs in each PM&apos;s browser (Chrome or Edge with WebGPU); the server only serves the pages.</p>
        </StatusCard>
        <StatusCard
          title="Error tracking"
          on={!!errorHost}
          text={
            errorHost
              ? `Server and browser errors go to ${errorHost}.`
              : "Errors only reach the server log. To turn it on, add NEXT_PUBLIC_SENTRY_DSN (from Sentry or GlitchTip) to the server's .env, then rebuild and restart."
          }
        >
          {errorHost && <TestErrorButton />}
        </StatusCard>
        <div className={CARD}>
          <p className="text-sm font-semibold text-slate-900">Version running</p>
          <p className="mt-1 text-sm text-slate-700">
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{build.commit}</code>
            {build.branch && <span className="ml-2 text-xs text-slate-500">on {build.branch}</span>}
          </p>
          {build.subject && <p className="mt-1 truncate text-xs text-slate-600" title={build.subject}>{build.subject}</p>}
          <p className="mt-1 text-xs text-slate-400">
            {build.commitDate ? `Committed ${fmt(build.commitDate)}` : "Commit date unknown"}
            {build.builtAt ? ` · built ${fmt(build.builtAt)}` : ""}. If a merged change isn&apos;t here, the server hasn&apos;t been updated since.
          </p>
        </div>
        <DatabasePoolCard />
        <FileStorageCard inDb={files.inDb} inStorage={files.inStorage} />
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_4px_14px_rgba(15,23,42,0.04)]">
        <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Jobs</h2>
        <ul className="divide-y divide-slate-100">
          {JOBS.map((j) => {
            const last = runs.find((r) => r.job === j.name);
            return (
              <li key={j.name} className="flex items-start justify-between gap-4 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-slate-800">{j.label}</p>
                  <p className="text-sm text-slate-500">{j.description}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {describeSchedule(j.schedule)}
                    {last ? ` · last run ${fmt(last.startedAt)}: ${last.status.toLowerCase()}` : " · never run"}
                  </p>
                </div>
                <RunJobButton name={j.name} label={j.label} />
              </li>
            );
          })}
        </ul>
      </section>

      <section className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-[0_4px_14px_rgba(15,23,42,0.04)]">
        <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Recent runs</h2>
        {runs.length === 0 ? (
          <p className="px-4 py-6 text-sm text-slate-500">No runs yet.</p>
        ) : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Started</th>
                <th className="px-4 py-2">Job</th>
                <th className="px-4 py-2">Trigger</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {runs.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap px-4 py-2 text-slate-600">{fmt(r.startedAt)}</td>
                  <td className="px-4 py-2 text-slate-800">{JOBS.find((j) => j.name === r.job)?.label ?? r.job}</td>
                  <td className="px-4 py-2 text-slate-500">
                    {r.trigger === "manual" ? "By hand" : "Schedule"}
                    {r.attempt > 1 ? ` · attempt ${r.attempt}` : ""}
                  </td>
                  <td className="px-4 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[r.status] ?? "bg-slate-100 text-slate-600"}`}>{r.status.toLowerCase()}</span>
                  </td>
                  <td className="px-4 py-2 text-slate-600">{r.message ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </SettingsSection>
  );
}

const POOL_SOURCE = {
  url: "set by connection_limit in DATABASE_URL",
  env: "set by DB_CONNECTION_LIMIT",
  default: "the default; set DB_CONNECTION_LIMIT in the server's .env to change it",
} as const;

function FileStorageCard({ inDb, inStorage }: { inDb: number; inStorage: number }) {
  const bucket = fileStorageBucket();
  const n = (count: number) => `${count.toLocaleString("en-US")} file${count === 1 ? "" : "s"}`;
  return (
    <StatusCard
      title="File storage"
      on={!!bucket}
      text={
        bucket
          ? `Evidence and reports go to the Supabase Storage bucket "${bucket}".`
          : "Evidence and reports are kept in the database. To move them out, add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the server's .env (bucket: SUPABASE_STORAGE_BUCKET, private) and restart."
      }
    >
      <p className="text-xs text-slate-500">
        {n(inStorage)} in Storage, {n(inDb)} in the database.
        {bucket && inDb > 0 ? " The job “Move files to Storage” moves the rest, a batch every 15 minutes." : ""}
      </p>
    </StatusCard>
  );
}

function DatabasePoolCard() {
  const pool = poolSettings(process.env.DATABASE_URL);
  return (
    <div className={CARD}>
      <p className="text-sm font-semibold text-slate-900">Database connections</p>
      <p className="mt-1 text-sm text-slate-700">
        {pool ? `Up to ${pool.limit} per copy of the app (${POOL_SOURCE[pool.source]}).` : "DATABASE_URL isn't set."}
      </p>
      <p className="mt-1 text-xs text-slate-400">
        All copies (pm2 instances) together must stay below Supabase&apos;s pool size, with a few left for the dashboard, backups and migrations.
      </p>
    </div>
  );
}

// min-w-0 + break-words: long setting names (SUPABASE_SERVICE_ROLE_KEY) wrap instead of widening the card on a phone.
const CARD = "min-w-0 break-words rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_4px_14px_rgba(15,23,42,0.04)]";

/**
 * A server feature's card: its name with an On/Off pill, then what that means.
 * On is green. Off is grey for an optional feature, amber (offTone) where
 * something stops working without it; the scheduler passes its own tone.
 */
function StatusCard({ title, on, text, tone, offTone = "neutral", children }: { title: string; on: boolean; text: string; tone?: PillTone; offTone?: PillTone; children?: React.ReactNode }) {
  return (
    <div className={clsx(CARD, "space-y-2")}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">{title}</p>
        <TonePill tone={tone ?? (on ? "good" : offTone)}>{on ? "On" : "Off"}</TonePill>
      </div>
      {/* The pill says On or Off, so a leading "On: " / "Off: " in the text goes. */}
      <p className="text-sm text-slate-700">{text.replace(/^(On|Off)[:—-]\s*/, "").replace(/^./, (c) => c.toUpperCase())}</p>
      {children}
    </div>
  );
}
