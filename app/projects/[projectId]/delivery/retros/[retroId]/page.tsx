import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getModuleAccess, requireModuleAccess, requireUser } from "@/lib/rbac";
import { appBaseUrl } from "@/lib/email";
import { canViewRetros, isRetroOpen, isRetroSummary, RETRO_FORMAT_BY_KEY } from "@/lib/retro";
import { fmtDate } from "@/lib/status-report";
import { LocalDateTime } from "@/components/ui/local-date-time";
import { RetroBoard } from "./retro-board";

export const dynamic = "force-dynamic";

export default async function RetroPage(props: { params: Promise<{ projectId: string; retroId: string }> }) {
  const params = await props.params;
  const { projectId, retroId } = params;
  const [access, user] = await Promise.all([requireModuleAccess(projectId, "DELIVERY", "READ_LIMITED"), requireUser()]);
  if (!canViewRetros(user.role)) notFound();
  const canWrite = access === "WRITE";
  const canAddActions = canWrite && (await getModuleAccess(projectId, "ACTION_ITEMS")) === "WRITE";

  const retro = await prisma.retro.findFirst({
    where: { id: retroId, projectId },
    include: {
      sprint: { select: { name: true } },
      cards: { orderBy: { createdAt: "asc" }, include: { _count: { select: { votes: true } }, actionItem: { select: { id: true, status: true } } } },
      ratings: { select: { rating: true } },
    },
  });
  if (!retro) notFound();

  const [people, previous] = await Promise.all([
    canAddActions ? prisma.person.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
    prisma.retro.findFirst({
      where: { projectId, createdAt: { lt: retro.createdAt } },
      orderBy: { createdAt: "desc" },
      select: { title: true, cards: { where: { actionItemId: { not: null } }, select: { actionItem: { select: { id: true, description: true, status: true, ownerPerson: { select: { name: true } } } } } } },
    }),
  ]);

  const open = isRetroOpen(retro);
  const summary = isRetroSummary(retro.summary) ? retro.summary : null;
  const ratingAvg = retro.ratings.length ? retro.ratings.reduce((s, r) => s + r.rating, 0) / retro.ratings.length : null;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/projects/${projectId}/delivery/retros`} className="text-xs text-slate-500 hover:underline">
          ← All retros
        </Link>
        <h1 className="mt-1 text-xl font-semibold text-slate-900">{retro.title}</h1>
        <p className="text-sm text-slate-500">
          {RETRO_FORMAT_BY_KEY[retro.format]?.label ?? retro.format}
          {retro.sprint ? ` · ${retro.sprint.name}` : ""} · made {fmtDate(retro.createdAt.toISOString())} by {retro.createdBy} ·{" "}
          {retro.closedAt ? (
            `closed ${fmtDate(retro.closedAt.toISOString())}`
          ) : open ? (
            <>
              link open until <LocalDateTime value={retro.expiresAt.toISOString()} />
            </>
          ) : (
            "link expired"
          )}
        </p>
      </div>

      {summary && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-800">Summary</h2>
          <p className="mt-1 text-sm text-slate-600">
            {summary.cards} card{summary.cards === 1 ? "" : "s"} from {summary.participants} {summary.participants === 1 ? "person" : "people"} · {summary.actionItems} action item
            {summary.actionItems === 1 ? "" : "s"}
            {summary.averageRating != null ? ` · sprint rated ${summary.averageRating}/5 by ${summary.ratings}` : ""}
          </p>
          {summary.topCards.length > 0 && (
            <ol className="mt-2 list-decimal pl-5 text-sm text-slate-700">
              {summary.topCards.map((c, i) => (
                <li key={i}>
                  {c.text} <span className="text-slate-400">({c.column}, {c.votes} vote{c.votes === 1 ? "" : "s"})</span>
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      <RetroBoard
        projectId={projectId}
        retroId={retro.id}
        link={`${appBaseUrl()}/retro/${retro.token}`}
        open={open}
        closed={!!retro.closedAt}
        canWrite={canWrite}
        canAddActions={canAddActions}
        columns={retro.columns}
        ratingAvg={ratingAvg}
        ratingCount={retro.ratings.length}
        people={people}
        cards={retro.cards.map((c) => ({
          id: c.id,
          column: c.column,
          text: c.text,
          authorName: c.authorName,
          hidden: c.hidden,
          votes: c._count.votes,
          actionItem: c.actionItem ? { status: c.actionItem.status } : null,
        }))}
        carryOver={
          previous
            ? {
                title: previous.title,
                items: previous.cards
                  .map((c) => c.actionItem)
                  .filter((a): a is NonNullable<typeof a> => !!a)
                  .map((a) => ({ description: a.description, status: a.status, owner: a.ownerPerson?.name ?? null })),
              }
            : null
        }
      />
    </div>
  );
}
