import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { SettingsSection } from "../settings-section";
import { appBaseUrl } from "@/lib/email";
import { microsoftSettings } from "@/lib/integrations/msgraph";
import { KIND_LABELS, type IntegrationKind } from "@/lib/integrations/core";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

const STATUS_STYLE: Record<string, string> = { SUCCESS: "bg-good-50 text-good-700", PARTIAL: "bg-warn-50 text-warn-700", FAILED: "bg-risk-50 text-risk-700" };

/**
 * Super Admin overview of the free integrations (Phase 4): what IT has set up
 * on the server (never the secrets themselves) and every project's
 * connections, with recent failures.
 */
export default async function AdminIntegrationsPage() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) redirect("/settings");

  const [rows, failures] = await Promise.all([
    prisma.projectIntegration.findMany({ include: { project: { select: { id: true, name: true, deletedAt: true } } }, orderBy: [{ kind: "asc" }, { updatedAt: "desc" }] }),
    prisma.integrationSyncLog.findMany({ where: { status: "FAILED", startedAt: { gte: new Date(Date.now() - 7 * 86_400_000) } }, orderBy: { startedAt: "desc" }, take: 30 }),
  ]);
  const projectNames = new Map(rows.map((r) => [r.projectId, r.project.name]));
  const ms = microsoftSettings();
  const base = appBaseUrl();
  const fmt = (d: Date) => d.toLocaleString("en-US", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const set = (on: boolean) => (on ? <span className="text-good-700">Set</span> : <span className="text-warn-700">Not set</span>);

  return (
    <SettingsSection
      title="Integrations"
      description="Jira, Microsoft 365 and release pipelines: the server settings IT owns, and each project's connections. A project's own connections are made on its Setup → Integrations."
    >
      <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-4">
        <h2 className="text-sm font-semibold text-slate-800">Microsoft 365 (one Entra ID app registration)</h2>
        <p className="mt-1 text-xs text-slate-500">
          Gives staff Microsoft sign-in and lets the portal create Teams channels and SharePoint folders and read meeting calendars. Set on the server by IT; the values are never shown here.
        </p>
        <table className="mt-3 w-full text-left text-sm">
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-1.5 pr-3 text-slate-600">AZURE_AD_TENANT_ID, AZURE_AD_CLIENT_ID, AZURE_AD_CLIENT_SECRET</td>
              <td className="py-1.5">{set(!!ms)}</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-slate-600">MS_TEAMS_TEAM_ID (team for project channels)</td>
              <td className="py-1.5">{set(!!ms?.teamId)}</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-slate-600">MS_SHAREPOINT_SITE_ID (optional; else each channel&apos;s own folder)</td>
              <td className="py-1.5">{set(!!ms?.siteId)}{ms?.siteId ? <span className="text-slate-500"> · folder &quot;{ms.folder}&quot;</span> : null}</td>
            </tr>
            <tr>
              <td className="py-1.5 pr-3 text-slate-600">MICROSOFT_ALLOWED_DOMAINS / MICROSOFT_DEFAULT_ROLE</td>
              <td className="py-1.5 text-slate-700">{process.env.MICROSOFT_ALLOWED_DOMAINS || "any account in the tenant"} · new accounts are {({ PM: "PM", TEAM_MEMBER: "Team member" } as Record<string, string>)[process.env.MICROSOFT_DEFAULT_ROLE?.trim().toUpperCase() ?? ""] ?? "Guest"}</td>
            </tr>
          </tbody>
        </table>
        <div className="mt-3 rounded-md bg-slate-50 p-3 text-xs text-slate-600">
          <p className="font-medium text-slate-700">For IT</p>
          <p className="mt-1">
            Redirect URI: <code>{base}/api/auth/callback/azure-ad</code>
          </p>
          <p className="mt-1">Delegated permissions: openid, profile, email. Application permissions (admin consent): Channel.Create, ChannelSettings.Read.All, Files.ReadWrite.All (or Sites.Selected on the project site), Calendars.Read (an application access policy can limit it to PM mailboxes).</p>
        </div>
      </section>

      <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-4">
        <h2 className="text-sm font-semibold text-slate-800">Project connections</h2>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No project has connected anything yet. PMs do it on their project&apos;s Setup → Integrations.</p>
        ) : (
          <table className="mt-3 w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Project</th>
                <th className="py-1.5 pr-3 font-medium">Integration</th>
                <th className="py-1.5 pr-3 font-medium">On</th>
                <th className="py-1.5 pr-3 font-medium">Last run</th>
                <th className="py-1.5 font-medium">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows
                .filter((r) => !r.project.deletedAt)
                .map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="py-2 pr-3">
                      <Link className="text-brand-700 hover:underline" href={`/projects/${r.projectId}/setup/integrations`}>
                        {r.project.name}
                      </Link>
                    </td>
                    <td className="py-2 pr-3 text-slate-700">{KIND_LABELS[r.kind as IntegrationKind] ?? r.kind}</td>
                    <td className="py-2 pr-3">{r.enabled ? "Yes" : "No"}</td>
                    <td className="py-2 pr-3 text-xs text-slate-500">{r.lastSyncAt ? fmt(r.lastSyncAt) : "—"}</td>
                    <td className="py-2 text-xs">
                      {r.lastStatus ? <span className={`rounded-full px-2 py-0.5 font-medium ${STATUS_STYLE[r.lastStatus] ?? ""}`}>{r.lastStatus.toLowerCase()}</span> : "—"}
                      {r.lastMessage && <div className="mt-1 text-slate-600">{r.lastMessage}</div>}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-4">
        <h2 className="text-sm font-semibold text-slate-800">Failures in the last 7 days</h2>
        {failures.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">None.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {failures.map((f) => (
              <li key={f.id} className="py-2">
                <span className="text-xs text-slate-500">{fmt(f.startedAt)}</span> · <span className="font-medium text-slate-700">{projectNames.get(f.projectId) ?? "Project"}</span> · {KIND_LABELS[f.kind as IntegrationKind] ?? f.kind} {f.action}
                <div className="text-xs text-risk-700">{f.message}</div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </SettingsSection>
  );
}
