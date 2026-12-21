import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProjectAccess } from "@/lib/rbac";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { compareWbsNumbers } from "@/lib/format";
import { PageGuide } from "@/components/ui/page-guide";
import { UatDraftClient } from "./uat-draft-client";

export const dynamic = "force-dynamic";

// Experimental (plan section 8, item 3): drafts UAT test cases from WBS
// tasks with a small model that runs in the PM's own browser. Only Super
// Admin and the project's PM, with UAT write access, reach this page; for
// anyone else it doesn't exist.
export default async function UatDraftPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const projectId = params.projectId;
  const user = await requireProjectAccess(projectId);
  if (!(await aiAssistantAllowed(user, projectId, "UAT"))) notFound();

  const [tasks, cases, releases] = await Promise.all([
    prisma.wbsTask.findMany({
      where: { projectId },
      select: { id: true, wbsNumber: true, title: true, milestoneId: true, milestone: { select: { name: true } }, sprint: { select: { name: true } } },
    }),
    prisma.uatCase.findMany({ where: { projectId }, select: { title: true, scenario: true } }),
    prisma.release.findMany({ where: { projectId }, orderBy: { createdAt: "desc" }, select: { id: true, version: true, name: true } }),
  ]);
  tasks.sort((a, b) => compareWbsNumbers(a.wbsNumber, b.wbsNumber));

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/projects/${params.projectId}/delivery/uat`} prefetch={false} className="mb-1 inline-block text-xs text-slate-500 hover:text-slate-800">
          ← Back to UAT
        </Link>
        <h2 className="text-base font-semibold text-slate-900">
          Draft UAT test cases{" "}
          <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">Experimental</span>
        </h2>
        <p className="text-sm text-slate-500">
          Drafts test cases for WBS tasks with a small AI model that runs in your browser. Nothing leaves your computer. You review every
          case before anything is saved.
        </p>
      </div>

      <PageGuide
        id="uat-draft"
        title="How it works"
        points={[
          <>Pick the WBS tasks to test. For each, paste its requirement from the SRS if you can: without it the model guesses from the title alone.</>,
          <>The model writes 1 to 4 cases per task: the main path first, then the most important failure. You get a title, preconditions, steps, expected result and priority.</>,
          <>The first run downloads the model, about 2 GB, once. It stays in this browser until you remove it. It needs a recent Chrome or Edge with WebGPU.</>,
          <>Check every case, especially flagged ones: a small model sometimes invents details. Saved cases start as <strong>Not started</strong> under the release you pick.</>,
        ]}
      />

      <UatDraftClient
        projectId={projectId}
        tasks={tasks.map((t) => ({
          id: t.id,
          wbsNumber: t.wbsNumber,
          title: t.title,
          milestoneId: t.milestoneId,
          milestoneName: t.milestone?.name ?? null,
          sprintName: t.sprint?.name ?? null,
        }))}
        existingTitles={cases.map((c) => c.title)}
        coveredScenarios={cases.map((c) => c.scenario ?? "").filter(Boolean)}
        releases={releases.map((r) => ({ id: r.id, label: `${r.version} — ${r.name}` }))}
      />
    </div>
  );
}
