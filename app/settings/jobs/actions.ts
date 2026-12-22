"use server";

import { revalidatePath } from "next/cache";
import { requireUser, writeAudit } from "@/lib/rbac";
import { findJob, runJob, type RunOutcome } from "@/lib/jobs/runner";
import { sendEmail, appBaseUrl, isEmailConfigured } from "@/lib/email";
import { sendTestError as sendTestErrorEvent } from "@/lib/error-tracking";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

async function requireSuperAdmin() {
  const user = await requireUser();
  if (!can(user, "settings.manage")) throw new UserError("Only a Super Admin can run background jobs.");
  return user;
}

/** Runs a job immediately as its own run, separate from today's scheduled slot. */
export async function runJobNow(name: string): Promise<RunOutcome> {
  const user = await requireSuperAdmin();
  const job = findJob(name);
  if (!job) throw new UserError(`Unknown job "${name}".`);
  const outcome = await runJob(job, `manual-${new Date().toISOString()}`, "manual");
  await writeAudit({ actor: user, action: "update", entityType: "JobRun", summary: `Ran "${job.label}" by hand: ${outcome.status} — ${outcome.message.slice(0, 120)}` });
  revalidatePath("/settings/jobs");
  return outcome;
}

export async function sendTestEmail(): Promise<{ ok: boolean; message: string }> {
  const user = await requireSuperAdmin();
  if (!isEmailConfigured()) return { ok: false, message: "Email isn't configured: set SMTP_HOST (and SMTP_USER/SMTP_PASS if the relay needs them)." };
  const result = await sendEmail({
    to: user.email,
    subject: "PM Portal test email",
    text: `This is a test from ${appBaseUrl()}. If you can read it, digests and alert emails will reach people.`,
    html: `<p>This is a test from <a href="${appBaseUrl()}">${appBaseUrl()}</a>. If you can read it, digests and alert emails will reach people.</p>`,
  });
  return result.sent ? { ok: true, message: `Sent to ${user.email}.` } : { ok: false, message: result.error ?? "Sending failed." };
}

export async function sendTestError(): Promise<{ ok: boolean; message: string }> {
  const user = await requireSuperAdmin();
  return sendTestErrorEvent(user.id);
}
