import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { ChecklistTable } from "@/components/checklist/checklist-table";
import { SubNav } from "@/components/ui/sub-nav";
import { PageGuide } from "@/components/ui/page-guide";
import { CHECKLIST_TYPE_BY_ROUTE } from "@/lib/checklist-types";
import { checklistSubNavOptions } from "@/lib/checklist-nav";
import { loadChecklistItems } from "@/lib/checklist-items";
import { requireModuleAccess, getCurrentUser } from "@/lib/rbac";
import { canViewQms } from "@/lib/qms";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { accessSubjectOf, can } from "@/lib/access-core";

// Retired route segments — "engineering" and "qa" were two separate
// checklist types/tabs until they merged into "delivery-qa" (see
// lib/checklist-types.ts). Any existing bookmark/notification link to the
// old URLs lands here instead of a 404.
const RETIRED_TYPE_SEGMENTS: Record<string, string> = { engineering: "delivery-qa", qa: "delivery-qa" };

export default async function ChecklistPage(props: { params: Promise<{ projectId: string; type: string }> }) {
  const params = await props.params;
  const retired = RETIRED_TYPE_SEGMENTS[params.type];
  if (retired) redirect(`/projects/${params.projectId}/checklist/${retired}`);

  const active = CHECKLIST_TYPE_BY_ROUTE[params.type];
  if (!active) notFound();

  const [access, user] = await Promise.all([requireModuleAccess(params.projectId, active.moduleName, "READ_LIMITED"), getCurrentUser()]);

  const [visibleItems, subNavOptions, people, aiExplain] = await Promise.all([
    loadChecklistItems(params.projectId, active.key, access),
    checklistSubNavOptions(params.projectId),
    access === "WRITE" || (can(user, "projects.override") && access === "READ_FULL") ? prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    // "Explain" on QMS-linked items (AI, experimental): the project's PM and Admin.
    user ? aiAssistantAllowed(user, params.projectId, active.moduleName) : Promise.resolve(false),
  ]);

  return (
    <div>
      <SubNav projectId={params.projectId} options={subNavOptions} />
      <div className="mb-4">
        <h2 className="text-base font-semibold text-slate-900">{active.label}</h2>
        <p className="text-sm text-slate-500">{active.description}</p>
      </div>

      <div className="mb-4">
        <PageGuide
          id="checklist-general"
          title="How to fill this in"
          points={[
            <>Set a <strong>Planned Date</strong> on each item — a late item gets a red &ldquo;N days late&rdquo; flag, and the <strong>Overdue</strong> tile shows just those. Marking it <strong>Completed</strong> fills today as the Actual Date if it&apos;s empty.</>,
            <>Marking an item <strong>Not Applicable</strong> removes it from the completion % entirely — it counts as out of scope, not as incomplete.</>,
            <>Client milestones and payments live on <strong>Milestones &amp; Payments</strong>, not here.</>,
            <>In Ongoing cadence, use <strong>Log</strong> each time an activity happens, with a link to the evidence.</>,
            ...(user && canViewQms(user)
              ? [<>An item with a <strong>QMS</strong> badge feeds the QMS Audit tab. It counts as done once it&apos;s Completed with an owner, actual date and link.</>]
              : []),
            ...(aiExplain ? [<>On a QMS item, <strong>Explain</strong> shows what the QMS asks for and the evidence it expects, and can put it in plain words with AI (experimental).</>] : []),
          ]}
        />
      </div>

      <ChecklistTable
        projectId={params.projectId}
        checklistType={active.key}
        items={visibleItems}
        stageOrder={active.stageOrder}
        stageLabel={active.stageLabel}
        access={access}
        viewer={accessSubjectOf(user!)}
        people={people}
        aiExplain={aiExplain}
      />
    </div>
  );
}
