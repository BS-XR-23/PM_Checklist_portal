import { prisma } from "@/lib/prisma";
import { requireModuleAccess, getModuleAccess, requireUser, seesContractMoney } from "@/lib/rbac";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { SubNav } from "@/components/ui/sub-nav";
import { PageGuide } from "@/components/ui/page-guide";
import { StatTile } from "@/components/ui/stat-tile";
import { IconTarget, IconClock, IconCheckCircle, IconDollar, IconAlertCircle } from "@/components/layout/icons";
import { formatMoney } from "@/lib/format";
import { summarizeCrs, crWarnings } from "@/lib/risks";
import { CrList } from "./cr-list";
import { PRESALES_STAGE_COLORS } from "@/lib/colors";
import { canViewPresales } from "@/lib/presales-pipeline";
import { canStartLeadFrom } from "@/lib/presales-lead-source-server";
import type { PresalesOutcome, PresalesStage } from "@prisma/client";

const dealState = (d: { outcome: PresalesOutcome; stage: PresalesStage }) => (d.outcome === "OPEN" ? PRESALES_STAGE_COLORS[d.stage].label : d.outcome === "WON" ? "Won" : "Lost");

export default async function CrLogPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const [access, riskAccess, deliveryAccess, milestonesAccess, user] = await Promise.all([
    requireModuleAccess(params.projectId, "CR_LOG", "READ_LIMITED"),
    getModuleAccess(params.projectId, "RISK_REGISTER"),
    getModuleAccess(params.projectId, "DELIVERY"),
    getModuleAccess(params.projectId, "MILESTONES"),
    requireUser(),
  ]);
  const canWrite = access === "WRITE";
  // "Check WBS impact" (AI): the project's PM and Super Admin, who can see the WBS it reads.
  const aiImpact = canWrite && deliveryAccess !== "NONE" && (await aiAssistantAllowed(user, params.projectId, "CR_LOG"));
  // Read Limited hides financial fields and Notes — stripped here, not just hidden in the browser.
  const financialsHidden = access === "READ_LIMITED";
  const subNavOptions = [
    ...(riskAccess !== "NONE" ? [{ href: "/risks", label: "Risk Register" }] : []),
    { href: "/change-requests", label: "CR Log" },
  ];

  // Presales leads from each CR (roadmap P2.5): only for roles that may see presales, never Clients or Guests.
  const showLeads = canViewPresales(user);
  const canStartLead = await canStartLeadFrom(user, params.projectId);
  const [crs, project] = await Promise.all([
    prisma.changeRequest.findMany({
      where: { projectId: params.projectId },
      orderBy: { crCode: "asc" },
      include: { presalesLeads: { where: { deletedAt: null }, take: showLeads ? undefined : 0, orderBy: { createdAt: "asc" }, select: { id: true, name: true, stage: true, outcome: true } } },
    }),
    // The contract figure beside Paid CR value is Milestones money: a Tech Lead sees CR rates, not the contract.
    seesContractMoney(milestonesAccess) ? prisma.project.findUnique({ where: { id: params.projectId }, select: { contractValue: true } }) : Promise.resolve(null),
  ]);

  const s = summarizeCrs(crs);
  const needFixing = crs.filter((cr) => crWarnings(cr, financialsHidden).length > 0).length;
  const withLeads = crs.map(({ presalesLeads, ...cr }) => ({ ...cr, leads: showLeads ? presalesLeads.map((d) => ({ id: d.id, name: d.name, state: dealState(d) })) : undefined }));
  const rows = financialsHidden ? withLeads.map((cr) => ({ ...cr, rate: null, notes: null, documentLink: null })) : withLeads;

  return (
    <div className="space-y-4">
      <SubNav projectId={params.projectId} options={subNavOptions} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Change requests</h2>
          <p className="text-sm text-slate-500">Work asked for beyond the signed scope — proposed, agreed with the client, and delivered.</p>
        </div>
        <a
          href={`/api/projects/${params.projectId}/change-requests/export`}
          className="shrink-0 rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Export .xlsx
        </a>
      </div>

      {canWrite && (
        <PageGuide
          id="cr-log"
          title="How the CR Log works"
          points={[
            <><strong>Man-days planned</strong> is your estimate while the CR is proposed; <strong>billable man-days</strong> is what the client agreed to pay for. Amount = billable man-days × rate — keep the rate in line with the CR Rate Policy from the PM Checklist&apos;s Planning stage.</>,
            <><strong>Paid CR value</strong> adds up only Paid CRs the client has agreed to (Approved, In Progress or Completed). Proposed, Rejected, Free and Exchange CRs add nothing.</>,
            <>Once a CR is agreed it should have client sign-off and an updated WBS — the list flags any that don&apos;t. To keep a declined CR on record, set it to Rejected rather than deleting it.</>,
            <>For QMS, link the <strong>CR document</strong> with the customer&apos;s approval on each agreed CR, and record its <strong>timeline effect</strong> (Edit).</>,
          ]}
        />
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatTile
          icon={<IconTarget />}
          iconWrapClass="bg-amber-50 text-amber-600"
          label="Waiting for approval"
          value={String(s.proposed.count)}
          subtitle={s.proposed.count ? `${s.proposed.plannedManDays} man-days estimated` : "proposed"}
        />
        <StatTile
          icon={<IconClock />}
          iconWrapClass="bg-blue-50 text-blue-600"
          label="Approved & in progress"
          value={String(s.inWork.count)}
          subtitle={s.inWork.count ? `${s.inWork.billableManDays} billable man-days` : "being delivered"}
        />
        <StatTile icon={<IconCheckCircle />} iconWrapClass="bg-emerald-50 text-emerald-600" label="Completed" value={String(s.completed)} subtitle={s.rejected ? `${s.rejected} rejected` : undefined} />
        {!financialsHidden && (
          <StatTile
            icon={<IconDollar />}
            iconWrapClass="bg-emerald-50 text-emerald-600"
            label="Paid CR value"
            value={formatMoney(s.paidValue)}
            subtitle={project?.contractValue ? `on top of the ${formatMoney(project.contractValue)} contract` : "agreed Paid CRs"}
          />
        )}
        <StatTile
          icon={<IconAlertCircle />}
          iconWrapClass={needFixing ? "bg-amber-50 text-amber-600" : "bg-slate-100 text-slate-500"}
          label="Need attention"
          value={String(needFixing)}
          subtitle="agreed but missing sign-off, WBS or amount"
          accentColor={needFixing ? "#D97706" : undefined}
        />
      </div>

      <CrList projectId={params.projectId} rows={rows} canWrite={canWrite} financialsHidden={financialsHidden} aiImpact={aiImpact} canStartLead={canStartLead} />
    </div>
  );
}
