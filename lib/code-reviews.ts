import "server-only";
import { randomUUID } from "crypto";
import type { AccessLevel, CodeReview, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getModuleAccess, meetsLevel, requireModuleWrite, writeAudit, type CurrentUser } from "@/lib/rbac";
import { pmPersonId } from "@/lib/jobs/auto-flags";
import { removeEvidenceFile, saveEvidenceFile } from "@/lib/evidence-files";
import {
  failedRequired,
  latestReviews,
  newlyFailed,
  parseCodeReview,
  pullRequestKey,
  pullRequestLabel,
  readParticipants,
  readReviewForm,
  reviewActionKey,
  reviewActionPrefix,
  type ParsedReview,
  type ReviewCheck,
  type ReviewFacts,
  type ReviewForm,
} from "@/lib/code-review-core";
import { toDateInputValue } from "@/lib/format";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

// Saving BS23 code review checklists. The rules are in lib/code-review-core.ts.

/** Reviews name the weak spots in the code, so they're for BS23 only, even when a client or guest was given the whole Delivery tab. */
const isOutside = (user: CurrentUser) => !can(user, "internal.read");

/** NONE, READ_FULL or WRITE: full read access to Delivery, and not a client or guest. */
export async function codeReviewAccess(projectId: string): Promise<AccessLevel> {
  const user = await getCurrentUser();
  if (!user || isOutside(user)) return "NONE";
  const access = await getModuleAccess(projectId, "DELIVERY");
  return meetsLevel(access, "READ_FULL") ? access : "NONE";
}

export async function requireCodeReviewWrite(projectId: string): Promise<CurrentUser> {
  const user = await requireModuleWrite(projectId, "DELIVERY");
  if (isOutside(user)) throw new UserError("Code reviews are for the project's own team.");
  return user;
}

type Db = Prisma.TransactionClient;

export const checksOf = (r: { checks: Prisma.JsonValue }) => r.checks as unknown as ReviewCheck[];

export const factsOf = (r: CodeReview): ReviewFacts => ({
  reviewedOn: r.reviewedOn?.toISOString().slice(0, 10) ?? null,
  participants: r.participants,
  branch: r.branch,
  pullRequest: r.pullRequest,
  reviewType: r.reviewType,
  checks: checksOf(r),
});

export async function readReviewFile(formData: FormData): Promise<{ file: File; parsed: ParsedReview }> {
  const file = formData.get("file");
  if (!file || typeof file !== "object" || !("arrayBuffer" in file) || (file as File).size === 0) throw new UserError("Choose the filled code review checklist.");
  const f = file as File;
  if (!/\.xlsx?$/i.test(f.name)) throw new UserError("Upload the checklist as an Excel file (.xlsx).");
  if (f.size > 5 * 1024 * 1024) throw new UserError("That file is over 5 MB.");
  return { file: f, parsed: parseCodeReview(await f.arrayBuffer()) };
}

/** The release, if it's one of this project's. */
export async function requireRelease(projectId: string, releaseId: string | null): Promise<{ id: string; version: string; releaseDate: Date | null } | null> {
  if (!releaseId) return null;
  const release = await prisma.release.findFirst({ where: { id: releaseId, projectId }, select: { id: true, version: true, releaseDate: true } });
  if (!release) throw new UserError("That release no longer exists. Reload the page.");
  return release;
}

const startOfToday = () => new Date(new Date().setHours(0, 0, 0, 0));

/** A week, or the release date when that's sooner. */
function dueDate(releaseDate: Date | null): Date {
  const today = startOfToday();
  const week = new Date(today);
  week.setDate(week.getDate() + 7);
  return releaseDate && releaseDate >= today && releaseDate < week ? releaseDate : week;
}

/** The author when exactly one person has that name, otherwise the project's PM. */
async function ownerFor(projectId: string, participants: string): Promise<string | null> {
  const { author } = readParticipants(participants);
  const matches = author ? await prisma.person.findMany({ where: { name: { equals: author, mode: "insensitive" } }, select: { id: true }, take: 2 }) : [];
  return matches.length === 1 ? matches[0].id : pmPersonId(projectId);
}

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
/** The review's own date (stored as UTC midnight), or the day it was saved. */
const whenOf = (r: { reviewedOn: Date | null; createdAt: Date }) =>
  r.reviewedOn ? r.reviewedOn.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : day(r.createdAt);

type SyncResult = { raised: number; closed: number };

/**
 * Which Done items a save may reopen: every failing check for a new review
 * (`keys` null), only the checks an edit newly failed, or none (a deletion).
 * `what` names the save in the item's note.
 */
type Reopen = { what: string; keys: string[] | null } | null;

/**
 * Brings one pull request's action items in line with its newest review: one per
 * failed Required check, Done once a later review passes it. An item someone
 * marked Done reopens only as `reopen` allows.
 */
async function syncActions(db: Db, projectId: string, prKey: string, reopen: Reopen, ownerPersonId: string | null, due: Date): Promise<SyncResult> {
  const reviews = await db.codeReview.findMany({ where: { projectId, prKey }, orderBy: { createdAt: "desc" }, take: 1 });
  const latest = reviews[0] ?? null;
  const failing = latest ? failedRequired(checksOf(latest)) : [];
  const existing = await db.actionItem.findMany({ where: { projectId, autoKey: { startsWith: reviewActionPrefix(prKey) } } });
  const result: SyncResult = { raised: 0, closed: 0 };
  let order = (await db.actionItem.aggregate({ where: { projectId }, _max: { order: true } }))._max.order ?? 0;

  for (const c of failing) {
    const autoKey = reviewActionKey(prKey, c.key);
    const item = existing.find((a) => a.autoKey === autoKey);
    if (!item) {
      await db.actionItem.create({
        data: {
          projectId,
          autoKey,
          order: ++order,
          description: `Fix from the code review of ${pullRequestLabel(latest!)}: ${c.short}`,
          ownerPersonId,
          dueDate: due,
          notes: [c.comment, "Raised automatically: this Required check failed. It closes when a later review of the same pull request passes it."].filter(Boolean).join("\n"),
        },
      });
      result.raised++;
    } else if (item.status === "Done" && reopen && (reopen.keys === null || reopen.keys.includes(c.key))) {
      await db.actionItem.update({ where: { id: item.id }, data: { status: "Open", dueDate: due, notes: [item.notes, `Failed again in ${reopen.what}.${c.comment ? ` ${c.comment}` : ""}`].filter(Boolean).join("\n") } });
      result.raised++;
    }
  }
  for (const item of existing) {
    if (item.status === "Done" || failing.some((c) => item.autoKey === reviewActionKey(prKey, c.key))) continue;
    const why = latest ? `Closed automatically: the check no longer fails in the review of ${whenOf(latest)}.` : "Closed automatically: the code review was deleted.";
    await db.actionItem.update({ where: { id: item.id }, data: { status: "Done", notes: [item.notes, why].filter(Boolean).join("\n") } });
    result.closed++;
  }
  return result;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const outcome = (facts: ReviewFacts, r: SyncResult) => {
  const failed = failedRequired(facts.checks).length;
  return `${failed ? `${plural(failed, "Required check")} failed` : "no Required check failed"}${r.raised ? `, ${plural(r.raised, "action item")} raised` : ""}${r.closed ? `, ${r.closed} closed` : ""}`;
};
const reviewDate = (facts: ReviewFacts) => (facts.reviewedOn ? new Date(`${facts.reviewedOn}T00:00:00Z`) : null);
const keyFor = (facts: ReviewFacts, id: string) => pullRequestKey(facts) ?? `review:${id}`;

/** A new review, from an uploaded sheet (with its file) or the portal's form (without one). */
async function createReview(input: { actor: CurrentUser; projectId: string; facts: ReviewFacts; releaseId: string | null; file?: File }): Promise<{ id: string; release: { version: string } | null } & SyncResult> {
  const { actor, projectId, facts } = input;
  const release = await requireRelease(projectId, input.releaseId);
  const ownerPersonId = await ownerFor(projectId, facts.participants);
  const stored = input.file ? await saveEvidenceFile({ projectId, file: input.file, uploadedBy: actor.name }) : null;
  const id = randomUUID();
  try {
    const result = await prisma.$transaction(async (db) => {
      const saved = await db.codeReview.create({
        data: {
          id,
          projectId,
          releaseId: release?.id ?? null,
          fileId: stored?.id ?? null,
          pullRequest: facts.pullRequest,
          branch: facts.branch,
          participants: facts.participants,
          reviewType: facts.reviewType,
          reviewedOn: reviewDate(facts),
          prKey: keyFor(facts, id),
          checks: facts.checks as unknown as Prisma.InputJsonValue,
          uploadedBy: actor.name,
        },
      });
      return syncActions(db, projectId, saved.prKey, { what: `the review of ${whenOf(saved)}`, keys: null }, ownerPersonId, dueDate(release?.releaseDate ?? null));
    });
    return { id, release, ...result };
  } catch (err) {
    if (stored) await removeEvidenceFile(stored.id).catch(() => {});
    throw err;
  }
}

export async function saveCodeReview(input: { actor: CurrentUser; projectId: string; formData: FormData; releaseId: string | null }): Promise<{ id: string } & SyncResult> {
  const { file, parsed } = await readReviewFile(input.formData);
  const { id, release, raised, closed } = await createReview({ ...input, facts: parsed, file });
  await writeAudit({ actor: input.actor, projectId: input.projectId, action: "create", entityType: "CodeReview", entityId: id, summary: `Uploaded the code review of ${pullRequestLabel(parsed)}${release ? ` for release ${release.version}` : ""}: ${outcome(parsed, { raised, closed })}` });
  return { id, raised, closed };
}

const todayYmd = () => toDateInputValue(new Date())!;

/** A review filled in on the portal's form. */
export async function saveCodeReviewForm(input: { actor: CurrentUser; projectId: string; form: ReviewForm; releaseId: string | null }): Promise<{ id: string } & SyncResult> {
  const facts = readReviewForm(input.form, todayYmd());
  const { id, release, raised, closed } = await createReview({ ...input, facts });
  await writeAudit({ actor: input.actor, projectId: input.projectId, action: "create", entityType: "CodeReview", entityId: id, summary: `Filled in the code review of ${pullRequestLabel(facts)}${release ? ` for release ${release.version}` : ""}: ${outcome(facts, { raised, closed })}` });
  return { id, raised, closed };
}

/**
 * Changes a review filled in on the portal (Draft to Final after fixes, a
 * corrected answer). One from an uploaded sheet isn't edited here, so it never
 * drifts from its file: upload a new version instead. Only checks this edit
 * newly fails reopen items someone marked Done. A new pull request moves the
 * review: the old one's items follow whatever review it has left.
 */
export async function editCodeReviewForm(actor: CurrentUser, review: CodeReview, form: ReviewForm): Promise<SyncResult> {
  if (review.fileId) throw new UserError("This review came from an uploaded sheet. Upload a new version of the sheet instead.");
  const facts = readReviewForm(form, todayYmd());
  const prKey = keyFor(facts, review.id);
  const release = await requireRelease(review.projectId, review.releaseId).catch(() => null);
  const ownerPersonId = await ownerFor(review.projectId, facts.participants);
  const before = checksOf(review);
  const result = await prisma.$transaction(async (db) => {
    const saved = await db.codeReview.update({
      where: { id: review.id },
      data: { pullRequest: facts.pullRequest, branch: facts.branch, participants: facts.participants, reviewType: facts.reviewType, reviewedOn: reviewDate(facts), prKey, checks: facts.checks as unknown as Prisma.InputJsonValue },
    });
    const moved = prKey !== review.prKey;
    const what = `the edited review of ${whenOf(saved)}`;
    const r = await syncActions(db, review.projectId, prKey, { what, keys: moved ? null : newlyFailed(before, facts.checks).map((c) => c.key) }, ownerPersonId, dueDate(release?.releaseDate ?? null));
    if (moved) {
      const left = await syncActions(db, review.projectId, review.prKey, null, ownerPersonId, dueDate(null));
      r.closed += left.closed;
    }
    return r;
  });
  await writeAudit({
    actor,
    projectId: review.projectId,
    action: "update",
    entityType: "CodeReview",
    entityId: review.id,
    summary: `Edited the code review of ${pullRequestLabel(facts)}: ${outcome(facts, result)}`,
    diff: { before: factsOf(review), after: facts },
  });
  return result;
}

export async function linkCodeReview(actor: CurrentUser, review: CodeReview, releaseId: string | null): Promise<void> {
  const release = await requireRelease(review.projectId, releaseId);
  await prisma.codeReview.update({ where: { id: review.id }, data: { releaseId: release?.id ?? null } });
  await writeAudit({ actor, projectId: review.projectId, action: "update", entityType: "CodeReview", entityId: review.id, summary: `${release ? `Linked the code review of ${pullRequestLabel(review)} to release ${release.version}` : `Unlinked the code review of ${pullRequestLabel(review)} from its release`}` });
}

export async function removeCodeReview(actor: CurrentUser, review: CodeReview): Promise<void> {
  const ownerPersonId = await ownerFor(review.projectId, review.participants);
  await prisma.$transaction(async (db) => {
    await db.codeReview.delete({ where: { id: review.id } });
    // An earlier review of the same pull request becomes the one that counts.
    await syncActions(db, review.projectId, review.prKey, null, ownerPersonId, dueDate(null));
  });
  if (review.fileId) await removeEvidenceFile(review.fileId);
  await writeAudit({ actor, projectId: review.projectId, action: "delete", entityType: "CodeReview", entityId: review.id, summary: `Deleted the code review of ${pullRequestLabel(review)}`, diff: { before: { ...review, reviewedOn: review.reviewedOn?.toISOString() ?? null, createdAt: review.createdAt.toISOString() } } });
}

/** The newest review of each pull request linked to these releases, by release. */
export async function reviewsByRelease(projectId: string): Promise<Map<string, CodeReview[]>> {
  const byRelease = new Map<string, CodeReview[]>();
  for (const r of latestReviews(await prisma.codeReview.findMany({ where: { projectId } }))) {
    if (r.releaseId) byRelease.set(r.releaseId, [...(byRelease.get(r.releaseId) ?? []), r]);
  }
  return byRelease;
}
