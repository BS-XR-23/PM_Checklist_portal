import "server-only";
import { Prisma, type ProjectIntegration } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getSystemActor } from "@/lib/system-actor";
import { notify, projectPmUserIds } from "@/lib/notify";
import { createSprintAs, updateSprintDatesAs } from "@/lib/delivery-core";
import { applyJiraPlan, planForProject } from "@/lib/jira-apply";
import { changeCount, missingPeopleNote, missingSprintsNote } from "@/lib/jira-import";
import { jiraConfigProblems, jiraJql, readJiraConfig, type JiraConfig } from "@/lib/integrations/core";
import { decryptSecret } from "@/lib/integrations/secrets";
import { recordSync, type SyncOutcome } from "@/lib/integrations/store";
import {
  discoverJiraFields,
  issuesToRows,
  jiraFieldList,
  jiraMyself,
  planSprintSync,
  probeJiraIssues,
  searchJiraIssues,
  type FetchLike,
  type JiraConnection,
} from "@/lib/integrations/jira-api";

// Jira live sync (Phase 4): every 15 minutes, on a Jira webhook, or when the
// PM clicks "Sync now". Reads the project's issues through the REST API and
// applies them exactly like the CSV re-import (lib/jira-apply.ts) as the
// System actor, so the Activity log shows each change as automatic.

const VIA = " (Jira sync)";

/** For tests: a stand-in for fetch. */
let fetchOverride: FetchLike | undefined;
export function setJiraFetchForTests(f: FetchLike | undefined) {
  fetchOverride = f;
}

export function connectionFor(integration: Pick<ProjectIntegration, "config" | "secret">): { conn: JiraConnection; config: JiraConfig } | { problems: string[] } {
  const config = readJiraConfig(integration.config);
  const token = decryptSecret(integration.secret);
  const problems = jiraConfigProblems(config, !!token);
  if (integration.secret && !token) problems.push("the saved token again (it can't be read: the portal's secret key changed)");
  if (problems.length) return { problems };
  return { conn: { config, token: token!, fetch: fetchOverride }, config };
}

/** Checks the settings work: who the token is, and that the filter finds issues. */
export async function testJiraConnection(integration: ProjectIntegration): Promise<SyncOutcome> {
  const c = connectionFor(integration);
  if ("problems" in c) return { status: "FAILED", message: `Add ${c.problems.join(", ")} first.` };
  const me = await jiraMyself(c.conn);
  const fields = await discoverJiraFields(c.conn);
  const sample = await probeJiraIssues(c.conn, jiraJql(c.config));
  const notes = [
    fields.storyPoints.length ? null : "no story points field was found, so points won't sync",
    fields.sprint ? null : "no sprint field was found, so sprints won't sync",
  ].filter(Boolean);
  return {
    status: notes.length ? "PARTIAL" : "SUCCESS",
    message: `Connected as ${me.displayName}; the filter finds ${sample.count}${sample.more ? "+" : ""} issue(s)${sample.firstKey ? `, such as ${sample.firstKey}` : ""}.${notes.length ? ` Note: ${notes.join("; ")}.` : ""}`,
  };
}

async function syncSprints(integration: ProjectIntegration, jiraSprints: ReturnType<typeof issuesToRows>["sprints"]): Promise<{ changes: number; errors: string[]; mismatches: string[] }> {
  const portal = await prisma.sprint.findMany({ where: { projectId: integration.projectId }, select: { id: true, name: true, startDate: true, endDate: true, startedAt: true, closedAt: true } });
  const plan = planSprintSync(jiraSprints, portal);
  const actor = await getSystemActor();
  const errors: string[] = [];
  let changes = 0;
  for (const s of plan.create) {
    try {
      await createSprintAs(actor, integration.projectId, s.name, s.startDate, s.endDate, VIA);
      changes++;
    } catch (err) {
      errors.push(`Sprint "${s.name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  for (const s of plan.redate) {
    try {
      await updateSprintDatesAs(actor, s.id, { startDate: s.startDate, endDate: s.endDate }, VIA);
      changes++;
    } catch (err) {
      errors.push(`Sprint "${s.name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (plan.mismatches.length) {
    // One alert per mismatch: starting or closing fixes the sprint's numbers, so the PM does it.
    for (const m of plan.mismatches) {
      await notify({
        userIds: await projectPmUserIds(integration.projectId),
        projectId: integration.projectId,
        type: "INTEGRATION_NOTICE",
        title: `Jira sprint: ${m}`,
        body: "Start or close it on Delivery → Sprints when you're ready; the portal doesn't do that for you because it fixes the sprint's planned and earned value.",
        href: `/projects/${integration.projectId}/delivery/sprints`,
        dedupeKey: `jira-sprint:${integration.id}:${m}`,
      });
    }
  }
  return { changes, errors, mismatches: plan.mismatches };
}

/** One sync of one project. With `issueKey`, only that issue (a webhook). */
export async function syncJiraProject(integration: ProjectIntegration, trigger: string, issueKey?: string): Promise<SyncOutcome> {
  return recordSync(integration, issueKey ? "webhook" : "sync", trigger, async () => {
    const c = connectionFor(integration);
    if ("problems" in c) return { status: "FAILED", message: `Jira isn't set up yet: add ${c.problems.join(", ")}.` };

    // The custom field ids differ per site: found once, then kept.
    let fields = c.config.fields;
    if (!fields || (!fields.sprint && fields.storyPoints.length === 0)) {
      fields = await discoverJiraFields(c.conn);
      await prisma.projectIntegration.update({
        where: { id: integration.id },
        data: { config: { ...(integration.config as Prisma.JsonObject), fields } as Prisma.InputJsonValue },
      });
    }

    const { issues, truncated } = await searchJiraIssues(c.conn, jiraJql(c.config, issueKey), jiraFieldList(fields));
    const { rows, sprints } = issuesToRows(issues, fields);

    let changes = 0;
    const errors: string[] = [];
    const notes: string[] = [];
    if (c.config.syncSprints && !issueKey) {
      const s = await syncSprints(integration, sprints);
      changes += s.changes;
      errors.push(...s.errors);
      if (s.mismatches.length) notes.push(`${s.mismatches.length} sprint(s) differ in state; the PMs were told`);
    }

    const plan = await planForProject(integration.projectId, rows, { addNew: c.config.createTasks, doneStatuses: c.config.doneStatuses });
    const actor = await getSystemActor();
    const applied = await applyJiraPlan(actor, integration.projectId, plan, { via: VIA });
    changes += changeCount(plan) + applied.created;
    errors.push(...applied.failed);
    if (truncated) notes.push(`only the first ${issues.length} issues were read`);
    const newWork = plan.newIssues.filter((i) => !i.epic).length;
    if (!c.config.createTasks && newWork) notes.push(`${newWork} issue(s) have no WBS task (turn on "Add new issues as tasks" to add them)`);
    const missingSprints = missingSprintsNote(plan);
    if (missingSprints) notes.push(missingSprints);
    const missingPeople = missingPeopleNote(plan);
    if (missingPeople) notes.push(missingPeople);
    notes.push(...plan.warnings);

    if (changes > 0) {
      try {
        revalidatePath(`/projects/${integration.projectId}`, "layout");
      } catch {
        // Outside a request: nothing to revalidate.
      }
    }

    const summary = issueKey
      ? `${issueKey}: ${applied.updated ? "updated" : applied.created ? "added as a task" : "no change"}.`
      : `Read ${issues.length} issue(s); ${applied.updated} task(s) updated${applied.created ? `, ${applied.created} added` : ""}.`;
    return {
      status: errors.length ? (applied.updated + applied.created > 0 ? "PARTIAL" : "FAILED") : "SUCCESS",
      message: [summary, ...notes].join(" "),
      changes,
      errors,
    };
  });
}

/** The 15-minute job: every enabled Jira integration on an active project. */
export async function runJiraSyncs(): Promise<string> {
  const integrations = await prisma.projectIntegration.findMany({
    where: { kind: "JIRA", enabled: true, project: { status: "ACTIVE", deletedAt: null } },
  });
  let failed = 0;
  let changes = 0;
  for (const i of integrations) {
    const r = await syncJiraProject(i, "schedule");
    if (r.status === "FAILED") failed++;
    changes += r.changes ?? 0;
  }
  return `Synced ${integrations.length} Jira project(s): ${changes} change(s)${failed ? `, ${failed} failed (see each project's sync log)` : ""}.`;
}
