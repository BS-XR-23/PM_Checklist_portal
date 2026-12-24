"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import {
  createWorkspaceAction,
  newJiraWebhookAction,
  newPipelineTokenAction,
  retrySyncAction,
  revokeJiraWebhookAction,
  revokePipelineTokenAction,
  saveJiraSettings,
  saveMeetingSettings,
  syncJiraNowAction,
  syncMeetingsNowAction,
  testJiraAction,
  type ActionResult,
  type JiraSettingsInput,
} from "./integration-actions";
import { errorText } from "@/lib/user-error";

const inputClass = "w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const labelClass = "block text-xs font-medium text-slate-600 mb-1";
const primary = "rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";
const secondary = "rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const danger = "rounded-md border border-risk-200 px-3 py-2 text-sm font-medium text-risk-700 hover:bg-risk-50 disabled:opacity-50";

type LastRun = { lastSyncAt: string | null; lastStatus: string | null; lastMessage: string | null };

type Props = {
  projectId: string;
  projectName: string;
  jira: LastRun & {
    enabled: boolean;
    config: Omit<JiraSettingsInput, "enabled" | "token">;
    hasToken: boolean;
    tokenReadable: boolean;
    hasWebhook: boolean;
    problems: string[];
  };
  microsoft: LastRun & {
    configured: boolean;
    teamConfigured: boolean;
    channel: { channelId: string; channelUrl: string; folderUrl: string | null; createdAt: string } | null;
    sharepointSite: boolean;
    meetings: { enabled: boolean; mailbox: string; tag: string };
    defaultMailbox: string | null;
    rules: { label: string; keywords: string[]; item: string | null }[];
  };
  pipeline: LastRun & { enabled: boolean; hasToken: boolean; tokenHint: string | null; tokenCreatedAt: string | null; releasesUrl: string; evidenceUrl: string };
  logs: { id: string; kind: string; action: string; trigger: string; status: string; message: string; changes: number; errors: string[]; startedAt: string; finished: boolean }[];
};

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const STATUS_STYLE: Record<string, string> = {
  SUCCESS: "bg-good-50 text-good-700",
  PARTIAL: "bg-warn-50 text-warn-700",
  FAILED: "bg-risk-50 text-risk-700",
};
const STATUS_TEXT: Record<string, string> = { SUCCESS: "OK", PARTIAL: "Partly", FAILED: "Failed" };

function StatusPill({ status }: { status: string | null }) {
  if (!status) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Not run yet</span>;
  return <span className={clsx("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_STYLE[status] ?? "bg-slate-100 text-slate-600")}>{STATUS_TEXT[status] ?? status}</span>;
}

function Section({ title, subtitle, last, children }: { title: string; subtitle: string; last?: LastRun; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <p className="text-sm text-slate-500">{subtitle}</p>
        </div>
        {last && (
          <div className="text-right text-xs text-slate-500">
            <StatusPill status={last.lastStatus} />
            {last.lastSyncAt && <div className="mt-1">Last run {when(last.lastSyncAt)}</div>}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

/** A token or link shown once, with a copy button. */
function OneTimeSecret({ value, onDone }: { value: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-3 rounded-md border border-warn-300 bg-warn-50 p-3">
      <p className="mb-2 text-xs font-medium text-warn-800">Copy it now: the portal keeps only a fingerprint and can&apos;t show it again.</p>
      <div className="flex gap-2">
        <input readOnly value={value} className={clsx(inputClass, "font-mono text-xs")} onFocus={(e) => e.currentTarget.select()} aria-label="New secret" />
        <button
          type="button"
          className={secondary}
          onClick={async () => {
            await navigator.clipboard.writeText(value).catch(() => undefined);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className={secondary} onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}

function useRunner() {
  const router = useRouter();
  const [pending, startTransition] = useActionTransition();
  const [result, setResult] = useState<{ key: string; r: ActionResult } | null>(null);
  const run = (key: string, fn: () => Promise<ActionResult>) =>
    startTransition(async () => {
      setResult(null);
      try {
        const r = await fn();
        setResult({ key, r });
      } catch (err) {
        setResult({ key, r: { ok: false, message: errorText(err) } });
      }
      router.refresh();
    });
  const Message = ({ k }: { k: string }) =>
    result && result.key === k && !result.r.secret ? (
      <p role="status" className={clsx("mt-3 text-sm", result.r.ok ? "text-good-700" : "text-risk-700")}>
        {result.r.message}
      </p>
    ) : null;
  return { pending, result, setResult, run, Message };
}

function JiraSection({ projectId, jira }: { projectId: string; jira: Props["jira"] }) {
  const { pending, result, setResult, run, Message } = useRunner();
  const [form, setForm] = useState<JiraSettingsInput>({ ...jira.config, enabled: jira.enabled, token: "" });
  const set = <K extends keyof JiraSettingsInput>(k: K, v: JiraSettingsInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const cloud = form.deployment === "cloud";

  return (
    <Section title="Jira" subtitle="Issues, status, story points, time logged and sprints, every 15 minutes and when Jira calls the webhook. The CSV import on Delivery → Tasks stays as a fallback." last={jira}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <span className={labelClass}>Jira type</span>
          <div className="flex gap-3 text-sm">
            {(["cloud", "server"] as const).map((d) => (
              <label key={d} className="inline-flex items-center gap-1.5">
                <input type="radio" name="jira-deployment" checked={form.deployment === d} onChange={() => set("deployment", d)} />
                {d === "cloud" ? "Cloud (atlassian.net)" : "Server / Data Center"}
              </label>
            ))}
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="jira-url">
            Site address
          </label>
          <input id="jira-url" className={inputClass} placeholder="https://bs23.atlassian.net" value={form.baseUrl} onChange={(e) => set("baseUrl", e.target.value)} />
        </div>
        {cloud && (
          <div>
            <label className={labelClass} htmlFor="jira-email">
              Account email (the token&apos;s owner)
            </label>
            <input id="jira-email" type="email" className={inputClass} value={form.email} onChange={(e) => set("email", e.target.value)} />
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="jira-token">
            {cloud ? "API token" : "Personal access token"}
          </label>
          <input
            id="jira-token"
            type="password"
            autoComplete="new-password"
            className={inputClass}
            placeholder={jira.hasToken ? (jira.tokenReadable ? "Saved — leave blank to keep it" : "Saved token can't be read — enter it again") : "Paste the token"}
            value={form.token}
            onChange={(e) => set("token", e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="jira-key">
            Project key
          </label>
          <input id="jira-key" className={clsx(inputClass, "uppercase")} placeholder="PMP" value={form.projectKey} onChange={(e) => set("projectKey", e.target.value.toUpperCase())} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="jira-jql">
            JQL filter (optional — replaces &quot;project = KEY&quot;)
          </label>
          <input id="jira-jql" className={clsx(inputClass, "font-mono text-xs")} placeholder='project = PMP AND issuetype in (Story, Task, Bug)' value={form.jql} onChange={(e) => set("jql", e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="jira-done">
            Other statuses that count as complete (optional, separated by commas)
          </label>
          <input id="jira-done" className={inputClass} placeholder="Dev done, Ready for release" value={form.doneStatuses} onChange={(e) => set("doneStatuses", e.target.value)} />
          <p className="mt-1 text-xs text-slate-500">Jira&apos;s own done statuses always count. The CSV import uses this list too.</p>
        </div>
      </div>
      <p className="mt-2 text-xs text-slate-500">Issues match WBS tasks by key: a task&apos;s WBS# must be its Jira key (for example PMP-12). Closed sprints are never changed.</p>
      <div className="mt-3 space-y-1.5 text-sm text-slate-700">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.syncSprints} onChange={(e) => set("syncSprints", e.target.checked)} />
          Add Jira sprints as draft sprints and keep draft sprint dates in step (you still start and close sprints)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.createTasks} onChange={(e) => set("createTasks", e.target.checked)} />
          Add issues that have no WBS task as new tasks (epics are left out)
        </label>
        <label className="flex items-center gap-2 font-medium">
          <input type="checkbox" checked={form.enabled} onChange={(e) => set("enabled", e.target.checked)} />
          Sync is on
        </label>
      </div>
      {jira.problems.length > 0 && <p className="mt-2 text-xs text-warn-700">Still needed: {jira.problems.join(", ")}.</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className={primary}
          disabled={pending}
          onClick={() =>
            run("jira", async () => {
              const r = await saveJiraSettings(projectId, form);
              if (r.ok) setForm((f) => ({ ...f, token: "" }));
              return r;
            })
          }
        >
          Save
        </button>
        <button type="button" className={secondary} disabled={pending || !jira.hasToken} onClick={() => run("jira", () => testJiraAction(projectId))}>
          Test connection
        </button>
        <button type="button" className={secondary} disabled={pending || !jira.enabled} onClick={() => run("jira", () => syncJiraNowAction(projectId))}>
          Sync now
        </button>
      </div>
      <Message k="jira" />

      <div className="mt-5 border-t border-slate-100 pt-4">
        <h3 className="text-sm font-semibold text-slate-800">Webhook (optional, for changes in seconds)</h3>
        <p className="mt-1 text-xs text-slate-500">
          A Jira admin adds the link under Jira settings → System → WebHooks, for &quot;Issue updated&quot;, &quot;Issue created&quot; and the sprint events, limited by JQL to this project.
          {jira.hasWebhook ? " A link is set up." : ""}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={secondary} disabled={pending} onClick={() => run("jira-hook", () => newJiraWebhookAction(projectId))}>
            {jira.hasWebhook ? "Make a new link" : "Make the webhook link"}
          </button>
          {jira.hasWebhook && (
            <button type="button" className={danger} disabled={pending} onClick={() => run("jira-hook", () => revokeJiraWebhookAction(projectId))}>
              Remove link
            </button>
          )}
        </div>
        {result?.key === "jira-hook" && result.r.secret && <OneTimeSecret value={result.r.secret} onDone={() => setResult(null)} />}
        <Message k="jira-hook" />
      </div>
    </Section>
  );
}

function MicrosoftSection({ projectId, projectName, ms }: { projectId: string; projectName: string; ms: Props["microsoft"] }) {
  const { pending, run, Message } = useRunner();
  const [meetings, setMeetings] = useState(ms.meetings);
  const teams = ms.channel;

  if (!ms.configured) {
    return (
      <Section title="Microsoft 365" subtitle="Teams channel and SharePoint folder, and meeting evidence from Outlook.">
        <p className="text-sm text-slate-600">
          Not set up for the portal yet. IT registers one Entra ID app (it also gives staff Microsoft sign-in) and sets its details on the server; see <strong>Settings → Integrations</strong>. Until then, create the channel and log meetings by hand.
        </p>
      </Section>
    );
  }

  return (
    <Section title="Microsoft 365" subtitle="Teams channel and SharePoint folder, and meeting evidence from Outlook." last={ms}>
      <h3 className="text-sm font-semibold text-slate-800">Teams channel and SharePoint folder</h3>
      {teams ? (
        <ul className="mt-2 space-y-1 text-sm">
          <li>
            Channel:{" "}
            <a className="text-brand-700 underline" href={teams.channelUrl} target="_blank" rel="noreferrer">
              open in Teams
            </a>
          </li>
          <li>
            Folder:{" "}
            {teams.folderUrl ? (
              <a className="text-brand-700 underline" href={teams.folderUrl} target="_blank" rel="noreferrer">
                open in SharePoint
              </a>
            ) : (
              <span className="text-warn-700">not linked yet — run it again in a few minutes</span>
            )}
          </li>
        </ul>
      ) : (
        <p className="mt-1 text-sm text-slate-600">
          Creates a channel named &quot;{projectName.slice(0, 50)}&quot;{ms.sharepointSite ? " and a project folder in the SharePoint site" : " (its Files tab is the project folder)"}, then completes the checklist item &quot;Create MS Teams channel and SharePoint space&quot; with the link.
        </p>
      )}
      <div className="mt-3">
        {ms.teamConfigured ? (
          <button type="button" className={teams ? secondary : primary} disabled={pending} onClick={() => run("teams", () => createWorkspaceAction(projectId))}>
            {teams ? (teams.folderUrl ? "Check again" : "Link the folder") : "Create channel and folder"}
          </button>
        ) : (
          <p className="text-xs text-warn-700">IT hasn&apos;t chosen the team project channels go in yet (MS_TEAMS_TEAM_ID).</p>
        )}
      </div>
      <Message k="teams" />

      <div className="mt-5 border-t border-slate-100 pt-4">
        <h3 className="text-sm font-semibold text-slate-800">Meeting evidence from Outlook</h3>
        <p className="mt-1 text-xs text-slate-500">
          Every hour, finished meetings in the calendar below whose title names the project and a ceremony — for example &quot;Sprint review – {meetings.tag || projectName}&quot; — are logged on the matching recurring item, with the meeting as evidence.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelClass} htmlFor="ms-mailbox">
              Calendar to read
            </label>
            <input id="ms-mailbox" type="email" className={inputClass} placeholder={ms.defaultMailbox ? `${ms.defaultMailbox} (the PM)` : "pm@brainstation-23.com"} value={meetings.mailbox} onChange={(e) => setMeetings((m) => ({ ...m, mailbox: e.target.value }))} />
          </div>
          <div>
            <label className={labelClass} htmlFor="ms-tag">
              Project name in meeting titles
            </label>
            <input id="ms-tag" className={inputClass} placeholder={projectName} value={meetings.tag} onChange={(e) => setMeetings((m) => ({ ...m, tag: e.target.value }))} />
          </div>
        </div>
        <table className="mt-3 w-full text-left text-xs">
          <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <tr>
              <th className="py-1 pr-3 font-medium">Title contains</th>
              <th className="py-1 font-medium">Logs on</th>
            </tr>
          </thead>
          <tbody className="text-slate-700">
            {ms.rules.map((r) => (
              <tr key={r.label} className="border-t border-slate-100">
                <td className="py-1 pr-3">{r.keywords.map((k) => `"${k}"`).join(" or ")}</td>
                <td className="py-1">{r.item ?? <span className="text-slate-400">no such recurring item on this project</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <label className="mt-3 flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={meetings.enabled} onChange={(e) => setMeetings((m) => ({ ...m, enabled: e.target.checked }))} />
          Meeting evidence is on
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={primary} disabled={pending} onClick={() => run("meetings", () => saveMeetingSettings(projectId, meetings))}>
            Save
          </button>
          <button type="button" className={secondary} disabled={pending || !ms.meetings.enabled} onClick={() => run("meetings", () => syncMeetingsNowAction(projectId))}>
            Check now
          </button>
        </div>
        <Message k="meetings" />
      </div>
    </Section>
  );
}

function PipelineSection({ projectId, pipe }: { projectId: string; pipe: Props["pipeline"] }) {
  const { pending, result, setResult, run, Message } = useRunner();
  const snippet = `- name: Tell the PM Portal
  if: always()
  run: |
    curl -fsS -X POST "${pipe.releasesUrl}" \\
      -H "Authorization: Bearer \${{ secrets.PM_PORTAL_TOKEN }}" \\
      -H "Content-Type: application/json" \\
      -d '{"version":"\${{ github.ref_name }}","environment":"production","status":"\${{ job.status }}","build":"\${{ github.run_number }}","url":"\${{ github.server_url }}/\${{ github.repository }}/actions/runs/\${{ github.run_id }}"}'
- name: Attach the security scan
  run: |
    curl -fsS -X POST "${pipe.evidenceUrl}" \\
      -H "Authorization: Bearer \${{ secrets.PM_PORTAL_TOKEN }}" \\
      -F version=\${{ github.ref_name }} -F kind=security-scan -F file=@zap-report.pdf`;

  return (
    <Section title="Release pipeline" subtitle="A deploy step creates or updates the release (version, build, environment, status); a security scan report attaches to it as evidence." last={pipe}>
      <p className="text-sm text-slate-600">
        {pipe.hasToken ? (
          <>
            A token is active ({pipe.tokenHint}
            {pipe.tokenCreatedAt ? `, made ${when(pipe.tokenCreatedAt)}` : ""}). Save it in the pipeline as the secret <code className="rounded bg-slate-100 px-1">PM_PORTAL_TOKEN</code>.
          </>
        ) : (
          "No token yet. Make one, save it as a secret in the pipeline, and add the step below."
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={pipe.hasToken ? secondary : primary} disabled={pending} onClick={() => run("pipe", () => newPipelineTokenAction(projectId))}>
          {pipe.hasToken ? "Make a new token" : "Make a token"}
        </button>
        {pipe.hasToken && (
          <button type="button" className={danger} disabled={pending} onClick={() => run("pipe", () => revokePipelineTokenAction(projectId))}>
            Revoke
          </button>
        )}
      </div>
      {result?.key === "pipe" && result.r.secret && <OneTimeSecret value={result.r.secret} onDone={() => setResult(null)} />}
      <Message k="pipe" />
      <details className="mt-4">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Example step (GitHub Actions; any CI that can run curl works)</summary>
        <pre className="mt-2 overflow-x-auto rounded-md bg-slate-900 p-3 text-xs text-slate-100">{snippet}</pre>
        <p className="mt-2 text-xs text-slate-500">
          Fields: <code>version</code> (required), <code>name</code>, <code>environment</code> (production, staging, uat, qa, dev), <code>type</code>, <code>status</code> (started, succeeded, failed, rolled_back), <code>build</code>, <code>notes</code>, <code>commit</code>, <code>url</code>, <code>date</code>. A production release marked succeeded completes the deployment checklist item.
        </p>
      </details>
    </Section>
  );
}

const KIND_TEXT: Record<string, string> = { JIRA: "Jira", MICROSOFT: "Microsoft 365", PIPELINE: "Pipeline" };
const ACTION_TEXT: Record<string, string> = { sync: "Sync", webhook: "Webhook", test: "Connection test", workspace: "Teams/SharePoint", meetings: "Meetings", release: "Release", evidence: "Release evidence" };

function SyncLog({ projectId, logs }: { projectId: string; logs: Props["logs"] }) {
  const { pending, run, Message } = useRunner();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Section title="Sync log" subtitle="The last 40 syncs, webhooks and pipeline calls. Quiet scheduled runs are cleared after 7 days, the rest after 90.">
      {logs.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">When</th>
                <th className="py-1.5 pr-3 font-medium">What</th>
                <th className="py-1.5 pr-3 font-medium">Result</th>
                <th className="py-1.5 pr-3 font-medium">Details</th>
                <th className="py-1.5 font-medium" />
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id} className="border-t border-slate-100 align-top">
                  <td className="whitespace-nowrap py-2 pr-3 text-xs text-slate-500">{when(l.startedAt)}</td>
                  <td className="py-2 pr-3 text-xs">
                    <div className="font-medium text-slate-700">
                      {KIND_TEXT[l.kind] ?? l.kind} · {ACTION_TEXT[l.action] ?? l.action}
                    </div>
                    <div className="text-slate-400">{l.trigger}</div>
                  </td>
                  <td className="py-2 pr-3">{l.finished ? <StatusPill status={l.status} /> : <span className="text-xs text-slate-500">Running…</span>}</td>
                  <td className="py-2 pr-3 text-xs text-slate-700">
                    {l.message}
                    {l.errors.length > 0 && (
                      <>
                        {" "}
                        <button type="button" className="text-brand-700 underline" onClick={() => setOpen(open === l.id ? null : l.id)}>
                          {open === l.id ? "Hide" : `${l.errors.length} problem(s)`}
                        </button>
                        {open === l.id && (
                          <ul className="mt-1 list-disc pl-4 text-risk-700">
                            {l.errors.map((e, i) => (
                              <li key={i}>{e}</li>
                            ))}
                          </ul>
                        )}
                      </>
                    )}
                  </td>
                  <td className="py-2 text-right">
                    {l.finished && l.status !== "SUCCESS" && l.kind !== "PIPELINE" && (
                      <button type="button" className="text-xs font-medium text-brand-700 hover:underline disabled:opacity-50" disabled={pending} onClick={() => run("log", () => retrySyncAction(projectId, l.id))}>
                        Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Message k="log" />
    </Section>
  );
}

export function IntegrationsClient(props: Props) {
  return (
    <div className="space-y-6">
      <JiraSection projectId={props.projectId} jira={props.jira} />
      <MicrosoftSection projectId={props.projectId} projectName={props.projectName} ms={props.microsoft} />
      <PipelineSection projectId={props.projectId} pipe={props.pipeline} />
      <SyncLog projectId={props.projectId} logs={props.logs} />
    </div>
  );
}
