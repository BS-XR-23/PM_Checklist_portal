import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/rbac";
import { CHECKLIST_TYPES, templateStagesFor, type ChecklistType } from "@/lib/checklist-types";
import { ChecklistTemplateBoard, type BoardType, type TemplateItemWithStage } from "./checklist-template-board";
import { listProjectRoles } from "@/lib/staffing";
import { PresalesTemplateItemRow } from "./presales-template-item-row";
import { AddPresalesTemplateItemButton } from "./add-presales-template-item-button";
import { ExportTemplatesMenu } from "./export-templates-menu";
import { SettingsSection } from "../settings-section";
import { can } from "@/lib/access-core";

export const dynamic = "force-dynamic";

export default async function ChecklistTemplatePage() {
  const currentUser = await requireUser();
  if (!can(currentUser, "settings.manage")) redirect("/settings");

  const [items, presalesItems] = await Promise.all([
    prisma.checklistTemplateItem.findMany({ orderBy: [{ type: "asc" }, { order: "asc" }] }),
    prisma.presalesChecklistTemplateItem.findMany({ orderBy: { order: "asc" } }),
  ]);

  const itemsByType = {} as Record<ChecklistType, TemplateItemWithStage[]>;
  for (const c of CHECKLIST_TYPES) itemsByType[c.key] = [];
  for (const item of items) {
    const list = itemsByType[item.type as ChecklistType];
    if (list) list.push(item);
  }

  const types: BoardType[] = CHECKLIST_TYPES.map((c) => ({ key: c.key, label: c.label, stages: templateStagesFor(c) }));

  // Owner roles come from Settings → Project roles (retired ones only to label items that still name them).
  const ownerRoles = (await listProjectRoles({ includeRetired: true })).map((r) => ({ key: r.key, name: r.name, isActive: r.isActive }));

  return (
    <SettingsSection
      title="Checklist Template"
      description={
        <>
          <p>
            The master checklists new projects/opportunities are created from. Editing here only affects
            projects/opportunities created afterward — existing ones keep the checklist they already have.
          </p>
          <p>
            Under each item: when it&apos;s due (days from the project start or end), who owns it by default, and the project types it doesn&apos;t apply to.
            New projects and each project&apos;s Setup tab use these to fill in dates and owners.
          </p>
        </>
      }
      actions={<ExportTemplatesMenu />}
    >
      <ChecklistTemplateBoard types={types} itemsByType={itemsByType} ownerRoles={ownerRoles} />

      <section className="space-y-4 rounded-2xl border border-white bg-white shadow-[0_10px_30px_rgba(15,23,42,0.06)] p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Presales Checklist</h2>
          <p className="text-sm text-slate-500">
            The standard playbook every new presales opportunity is seeded with. Flat — no stages, since the
            presales process is much shorter than delivery.
          </p>
        </div>
        <div className="space-y-2">
          {presalesItems.map((item) => (
            <PresalesTemplateItemRow key={item.id} item={item} />
          ))}
          <AddPresalesTemplateItemButton />
        </div>
      </section>
    </SettingsSection>
  );
}
