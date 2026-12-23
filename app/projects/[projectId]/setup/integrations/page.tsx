import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, isProjectPm, requireProjectAccess } from "@/lib/rbac";
import { appBaseUrl } from "@/lib/email";
import { PageGuide } from "@/components/ui/page-guide";
import { SubNav } from "@/components/ui/sub-nav";
import { DEFAULT_MEETING_RULES, jiraConfigProblems, readJiraConfig, readMicrosoftConfig, readPipelineConfig } from "@/lib/integrations/core";
import { decryptSecret } from "@/lib/integrations/secrets";
import { microsoftStatus } from "@/lib/integrations/msgraph";
import { IntegrationsClient } from "./integrations-client";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const projectId = params.projectId;
  const user = await requireProjectAccess(projectId);
  // The same people as Setup: the project's PM and Super Admin.
  if (!(await isProjectPm(user, projectId))) notFound();
  if ((await getModuleAccess(projectId, "PM_CHECKLIST")) !== "WRITE") notFound();

  const [project, rows, logs, pm, ceremonyItems] = await Promise.all([
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } }),
    prisma.projectIntegration.findMany({ where: { projectId } }),
    prisma.integrationSyncLog.findMany({ where: { projectId }, orderBy: { startedAt: "desc" }, take: 40 }),
    prisma.projectMembership.findFirst({ where: { projectId, accessRole: "PM", user: { isActive: true } }, orderBy: { createdAt: "asc" }, select: { user: { select: { email: true } } } }),
    prisma.checklistItem.findMany({ where: { projectId, isRecurring: true, qmsRefs: { hasSome: DEFAULT_MEETING_RULES.map((r) => r.qmsRef) } }, select: { qmsRefs: true, itemText: true } }),
  ]);
  const byKind = Object.fromEntries(rows.map((r) => [r.kind, r]));
  const jira = byKind.JIRA;
  const ms = byKind.MICROSOFT;
  const pipe = byKind.PIPELINE;
  const jiraConfig = readJiraConfig(jira?.config);
  const tokenReadable = !!decryptSecret(jira?.secret);
  const msConfig = readMicrosoftConfig(ms?.config);
  const base = appBaseUrl();
  const msStatus = microsoftStatus();

  const status = (r: typeof jira) => (r ? { lastSyncAt: r.lastSyncAt?.toISOString() ?? null, lastStatus: r.lastStatus, lastMessage: r.lastMessage } : { lastSyncAt: null, lastStatus: null, lastMessage: null });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <SubNav
        projectId={projectId}
        options={[
          { href: "/setup", label: "Project setup" },
          { href: "/setup/integrations", label: "Integrations" },
        ]}
      />
      <PageGuide
        id="project-integrations"
        title="How integrations work"
        points={[
          <>Each connection fills the portal from a tool the team already uses, so nobody types or uploads it. Everything a sync changes shows as <strong>System</strong> in the Activity log.</>,
          <>Nothing here costs money: Jira, Microsoft 365 and the Git host are tools BS23 already pays for. Each needs a token or an approval from its admin first.</>,
          <>Every sync, webhook and pipeline call is in the sync log below, with what it changed or why it failed. Failed ones can be run again.</>,
        ]}
      />
      <IntegrationsClient
        projectId={projectId}
        projectName={project.name}
        jira={{
          enabled: jira?.enabled ?? false,
          config: { deployment: jiraConfig.deployment, baseUrl: jiraConfig.baseUrl, email: jiraConfig.email, projectKey: jiraConfig.projectKey, jql: jiraConfig.jql, createTasks: jiraConfig.createTasks, syncSprints: jiraConfig.syncSprints, doneStatuses: jiraConfig.doneStatuses.join(", ") },
          hasToken: !!jira?.secret,
          tokenReadable,
          hasWebhook: !!jira?.tokenHash,
          problems: jiraConfigProblems(jiraConfig, tokenReadable),
          ...status(jira),
        }}
        microsoft={{
          configured: msStatus.configured,
          teamConfigured: msStatus.teams,
          sharepointSite: msStatus.sharepointSite,
          channel: msConfig.teams ?? null,
          meetings: msConfig.meetings,
          defaultMailbox: pm?.user.email ?? null,
          rules: DEFAULT_MEETING_RULES.map((r) => ({
            label: r.label,
            keywords: r.keywords,
            item: ceremonyItems.find((i) => i.qmsRefs.includes(r.qmsRef))?.itemText ?? null,
          })),
          ...status(ms),
        }}
        pipeline={{ enabled: pipe?.enabled ?? false, hasToken: !!pipe?.tokenHash, ...readPipelineConfig(pipe?.config), releasesUrl: `${base}/api/hooks/pipeline/releases`, evidenceUrl: `${base}/api/hooks/pipeline/evidence`, ...status(pipe) }}
        logs={logs.map((l) => ({
          id: l.id,
          kind: l.kind,
          action: l.action,
          trigger: l.trigger,
          status: l.status,
          message: l.message,
          changes: l.changes,
          errors: Array.isArray(l.errors) ? (l.errors as unknown[]).map(String) : [],
          startedAt: l.startedAt.toISOString(),
          finished: !!l.finishedAt,
        }))}
      />
    </div>
  );
}
