import Link from "next/link";
import { notFound } from "next/navigation";
import type { ModuleName } from "@prisma/client";
import { requireProjectAccess, isProjectPm } from "@/lib/rbac";
import { aiAssistantEnabled } from "@/lib/ai-access";
import { aiAssistantAllowed } from "@/lib/ai-guard";
import { PageGuide } from "@/components/ui/page-guide";
import { AiModelStatus } from "./ai-model-status";

export const dynamic = "force-dynamic";

type Tool = {
  title: string;
  what: string;
  /** How to reach it once on the page, when it isn't the page itself. */
  how?: string;
  href: string;
  /** The module the draft is saved into (aiAssistantAllowed checks write access to it). */
  modules: ModuleName[];
};

// Every AI tool (plan section 8), in the order a PM meets them in a project.
// Each one lives on the page whose data it drafts; this page is the way in.
const GROUPS: { title: string; tools: Tool[] }[] = [
  {
    title: "Plan the work",
    tools: [
      {
        title: "PM Plan charter",
        what: "Drafts the objective, scope in and out, success criteria and assumptions from a brief you paste.",
        how: "Open the Charter section, then Draft from a brief.",
        href: "/pm-plan",
        modules: ["PM_PLAN"],
      },
      {
        title: "Sprint goal",
        what: "Suggests three one-line goals from a sprint's task titles.",
        how: "Open a sprint, then Suggest a goal.",
        href: "/delivery/sprints",
        modules: ["DELIVERY"],
      },
      {
        title: "Change request impact",
        what: "From the client's words, picks the WBS items a change touches and the new work it needs, sized S/M/L.",
        how: "Open a change request, then Check WBS impact.",
        href: "/change-requests",
        modules: ["CR_LOG"],
      },
    ],
  },
  {
    title: "Test and track",
    tools: [
      {
        title: "UAT test cases",
        what: "Drafts test cases (preconditions, steps, expected result) for the WBS tasks you pick.",
        href: "/delivery/uat/draft",
        modules: ["UAT"],
      },
      {
        title: "Meeting notes",
        what: "Reads free-form minutes into action items, decisions and risks, with owners and due dates only when the notes say them.",
        how: "Import meeting notes, then Read with AI.",
        href: "/decisions",
        modules: ["ACTION_ITEMS", "DECISION_LOG"],
      },
      {
        title: "Explain a checklist item",
        what: "What a QMS item asks for and what evidence counts, in plain words.",
        how: "Explain on any checklist row.",
        href: "/checklist/pm",
        modules: ["PM_CHECKLIST"],
      },
      {
        title: "Explain CPI and SPI",
        what: "Explains a sprint's SPI and Effort Index and the tasks behind them. Internal only.",
        how: "Open a sprint, then Explain these numbers.",
        href: "/delivery/sprints",
        modules: ["DELIVERY"],
      },
    ],
  },
  {
    title: "Report and write to the client",
    tools: [
      {
        title: "Sprint report note and cover email",
        what: "Drafts the PM note for a sprint report, and the email to send with it.",
        href: "/reports#sprint",
        modules: ["DELIVERY"],
      },
      {
        title: "UAT blockers note and sign-off email",
        what: "Drafts the UAT report's blockers and risks, and the email asking for sign-off.",
        href: "/reports#uat",
        modules: ["UAT"],
      },
      {
        title: "Delay notice",
        what: "Drafts the email telling the client a milestone moved, from the dates and the reason you give.",
        how: "Draft delay notice on a milestone whose forecast is later than planned.",
        href: "/milestones",
        modules: ["MILESTONES"],
      },
    ],
  },
];

/**
 * The AI assistant's front door (experimental, plan section 8): every tool
 * on one page, each linking to where it works. Super Admin and the project's
 * PM only, and only when the server turns the assistant on; anyone else gets
 * a 404, as the tools themselves do.
 */
export default async function AiAssistantPage(props: { params: Promise<{ projectId: string }> }) {
  const params = await props.params;
  const { projectId } = params;
  const user = await requireProjectAccess(projectId);
  if (!aiAssistantEnabled() || !(await isProjectPm(user, projectId))) notFound();

  const modules = Array.from(new Set(GROUPS.flatMap((g) => g.tools.flatMap((t) => t.modules))));
  const allowed = new Map(await Promise.all(modules.map(async (m) => [m, await aiAssistantAllowed(user, projectId, m)] as const)));
  const usable = (t: Tool) => t.modules.some((m) => allowed.get(m));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h2 className="text-base font-semibold text-slate-900">
          AI assistant <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">Experimental</span>
        </h2>
        <p className="text-sm text-slate-500">
          A small AI model that runs in your browser drafts text and lists for you. Nothing leaves your computer, and nothing is saved or sent until you check it.
        </p>
      </div>

      <PageGuide
        id="ai-assistant"
        title="How the AI assistant works"
        points={[
          <>Each tool sits on the page whose data it drafts. Pick one below to go there.</>,
          <>
            The first draft downloads the model once, about <strong>2 GB</strong> (or 1 GB for the light one), into this browser. It needs a recent Chrome or Edge
            with WebGPU.
          </>,
          <>Code works out every number and date; the model only writes words. It can still miss or invent things, so check every line before you save or send it.</>,
        ]}
      />

      <AiModelStatus />

      {GROUPS.map((g) => (
        <section key={g.title} className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-400">{g.title}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {g.tools.map((t) => {
              const ok = usable(t);
              return (
                <div key={t.title} className={`flex flex-col rounded-xl border bg-white p-4 ${ok ? "border-slate-200" : "border-dashed border-slate-200 opacity-60"}`}>
                  <h4 className="text-sm font-semibold text-slate-900">{t.title}</h4>
                  <p className="mt-1 flex-1 text-xs leading-relaxed text-slate-600">{t.what}</p>
                  {t.how && <p className="mt-2 text-[11px] text-slate-500">{t.how}</p>}
                  {ok ? (
                    <Link
                      href={`/projects/${projectId}${t.href}`}
                      prefetch={false}
                      className="mt-3 inline-flex w-fit items-center rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
                    >
                      Open →
                    </Link>
                  ) : (
                    <p className="mt-3 text-[11px] text-slate-500">Needs write access to this part of the project.</p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
