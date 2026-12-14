import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireProjectAccess } from "@/lib/rbac";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { PageGuide } from "@/components/ui/page-guide";
import { SrsToWbsClient } from "./srs-to-wbs-client";

export const dynamic = "force-dynamic";

// Experimental (plan section 8): drafts a WBS from an SRS with a small model
// that runs in the PM's own browser. Only Super Admin and the project's PM
// reach this page; for anyone else it doesn't exist.
export default async function SrsToWbsPage({ params }: { params: { projectId: string } }) {
  const user = await requireProjectAccess(params.projectId);
  if (!(await aiAssistantAllowed(user, params.projectId))) notFound();
  const existingTasks = await prisma.wbsTask.count({ where: { projectId: params.projectId } });

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/projects/${params.projectId}/delivery/tasks`} prefetch={false} className="mb-1 inline-block text-xs text-slate-500 hover:text-slate-800">
          ← Back to Tasks
        </Link>
        <h2 className="text-base font-semibold text-slate-900">
          SRS to WBS <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">Experimental</span>
        </h2>
        <p className="text-sm text-slate-500">
          Drafts a WBS from an SRS with a small AI model that runs in your browser. The SRS never leaves your computer. You review
          every row before anything is saved.
        </p>
      </div>

      <PageGuide
        id="srs-to-wbs"
        title="How it works"
        points={[
          <>Upload the SRS as <strong>.docx</strong>, or paste its text. The page splits it by headings; untick sections with nothing to build.</>,
          <>The model reads one section at a time and lists its features and work items, each sized <strong>S</strong>, <strong>M</strong> or <strong>L</strong>. Mandays come from the size table, which you can change.</>,
          <>The first run downloads the model, about 2 GB, once. It stays in this browser until you remove it. It needs a recent Chrome or Edge with WebGPU.</>,
          <>Check every row: a small model misses things and sometimes invents them. Then save to the WBS or download a spreadsheet.</>,
        ]}
      />

      <SrsToWbsClient projectId={params.projectId} existingTasks={existingTasks} />
    </div>
  );
}
