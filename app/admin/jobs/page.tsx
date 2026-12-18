import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { poolSettings } from "@/lib/db-pool";
import { fileStorageBucket, storedFileCounts } from "@/lib/file-storage";
import { requireUser } from "@/lib/rbac";
import { AppShell } from "@/components/layout/app-shell";
import { HeaderBar } from "@/components/ui/header-bar";
import { JOBS, jobTimeZone } from "@/lib/jobs/runner";
import { describeSchedule } from "@/lib/jobs/clock";
import { emailFrom, isEmailConfigured } from "@/lib/email";
import { aiAssistantEnabled } from "@/lib/ai-access";
import { buildInfo } from "@/lib/build-info";
import { errorTrackingHost } from "@/lib/error-tracking-core";
import { WORKER_HEARTBEAT_KEY, parseHeartbeat, schedulerStatus } from "@/lib/jobs/worker-status";
import { RunJobButton, TestEmailButton, TestErrorButton } from "./job-buttons";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = {
  SUCCESS: "bg-emerald-50 text-emerald-700",
  FAILED: "bg-red-50 text-red-700",
  RUNNING: "bg-blue-50 text-blue-700",
};

export default async function JobsPage() {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/projects");

  const [runs, workerRow, files] = await Promise.all([
    prisma.jobRun.findMany({ orderBy: { startedAt: "desc" }, take: 100 }),
    prisma.appSetting.findUnique({ where: { key: WORKER_HEARTBEAT_KEY } }),
    storedFileCounts(),
  ]);
  const emailOn = isEmailConfigured();
  const aiOn = aiAssistantEnabled();
  const errorHost = errorTrackingHost();
  const build = buildInfo();
  const fmt = (d: Date) => d.toLocaleString("en-GB", { timeZone: jobTimeZone(), day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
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
  const toneClass = { ok: "text-emerald-700", warn: "text-amber-700", bad: "text-red-700" }[scheduler.tone];

  return (
    <AppShell user={user}>
      <HeaderBar title="Jobs & Email" subtitle="Background jobs that keep alerts and digests going, the email set-up they use, and what this server runs." />
      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        <section className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-800">Scheduler</p>
            <p className={`mt-1 text-sm ${toneClass}`}>{scheduler.headline}</p>
            {scheduler.notes.map((n) => (
              <p key={n} className="mt-1 text-xs text-slate-500">
                {n}
              </p>
            ))}
            <p className="mt-1 text-xs text-slate-400">Times are in {jobTimeZone()}.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <p className="text-sm font-medium text-slate-800">Email</p>
            <p className={`text-sm ${emailOn ? "text-emerald-700" : "text-amber-700"}`}>
              {emailOn ? `On — sending from ${emailFrom()}.` : "Off — set SMTP_HOST (plus SMTP_USER, SMTP_PASS, EMAIL_FROM) to send email. Alerts still show in the portal."}
            </p>
            <TestEmailButton />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-800">AI assistant (experimental)</p>
            <p className={`mt-1 text-sm ${aiOn ? "text-emerald-700" : "text-amber-700"}`}>
              {aiOn
                ? "On — Super Admin and each project's PM see the AI assistant tab and the AI tools."
                : "Off — nobody sees the AI tools. To turn it on, add AI_ASSISTANT_ENABLED=true to the server's .env and restart the app (pm2 restart <app> --update-env)."}
            </p>
            <p className="mt-1 text-xs text-slate-400">The model runs in each PM&apos;s browser (Chrome or Edge with WebGPU); the server only serves the pages.</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2">
            <p className="text-sm font-medium text-slate-800">Error tracking</p>
            <p className={`text-sm ${errorHost ? "text-emerald-700" : "text-amber-700"}`}>
              {errorHost
                ? `On — server and browser errors go to ${errorHost}.`
                : "Off — errors only reach the server log. To turn it on, add NEXT_PUBLIC_SENTRY_DSN (from Sentry or GlitchTip) to the server's .env, then rebuild and restart."}
            </p>
            {errorHost && <TestErrorButton />}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm font-medium text-slate-800">Version running</p>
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

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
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

        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Recent runs</h2>
          {runs.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-500">No runs yet.</p>
          ) : (
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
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
      </main>
    </AppShell>
  );
}

const POOL_SOURCE = {
  url: "set by connection_limit in DATABASE_URL",
  env: "set by DB_CONNECTION_LIMIT",
  default: "the default; set DB_CONNECTION_LIMIT in the server's .env to change it",
} as const;

function FileStorageCard({ inDb, inStorage }: { inDb: number; inStorage: number }) {
  const bucket = fileStorageBucket();
  const n = (count: number) => `${count.toLocaleString("en-GB")} file${count === 1 ? "" : "s"}`;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-sm font-medium text-slate-800">File storage</p>
      <p className={`mt-1 text-sm ${bucket ? "text-emerald-700" : "text-amber-700"}`}>
        {bucket
          ? `On — evidence and reports go to the Supabase Storage bucket "${bucket}".`
          : "Off — evidence and reports are kept in the database. To move them out, add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to the server's .env (bucket: SUPABASE_STORAGE_BUCKET, private) and restart."}
      </p>
      <p className="mt-1 text-xs text-slate-500">
        {n(inStorage)} in Storage, {n(inDb)} in the database.
        {bucket && inDb > 0 ? " The job “Move files to Storage” moves the rest, a batch every 15 minutes." : ""}
      </p>
    </div>
  );
}

function DatabasePoolCard() {
  const pool = poolSettings(process.env.DATABASE_URL);
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-sm font-medium text-slate-800">Database connections</p>
      <p className="mt-1 text-sm text-slate-700">
        {pool ? `Up to ${pool.limit} per copy of the app (${POOL_SOURCE[pool.source]}).` : "DATABASE_URL isn't set."}
      </p>
      <p className="mt-1 text-xs text-slate-400">
        All copies (pm2 instances) together must stay below Supabase&apos;s pool size, with a few left for the dashboard, backups and migrations.
      </p>
    </div>
  );
}
