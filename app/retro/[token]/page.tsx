import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { isRetroOpen, MAX_VOTES_PER_PERSON } from "@/lib/retro";
import { PublicRetroBoard } from "./public-board";

export const dynamic = "force-dynamic";

// Private link: never indexed, never cached by a shared proxy.
export const metadata: Metadata = { title: "Sprint retro", robots: { index: false, follow: false } };

/**
 * The team's retro page, opened from the private link the PM shares. No
 * login: the link is the credential (long and random, revocable from the
 * PM's side), and it shows only the retro itself — no project data beyond
 * the project's name and last retro's action items.
 */
export default async function PublicRetroPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  if (params.token.length < 20) notFound();
  const retro = await prisma.retro.findUnique({
    where: { token: params.token },
    include: {
      project: { select: { id: true, name: true } },
      cards: { where: { hidden: false }, orderBy: { createdAt: "asc" }, include: { _count: { select: { votes: true } } } },
    },
  });
  if (!retro) notFound();

  const me = (await cookies()).get("pm_retro_voter")?.value ?? "";
  const [myVotes, myRating, previous] = await Promise.all([
    me ? prisma.retroVote.findMany({ where: { retroId: retro.id, voterKey: me }, select: { cardId: true } }) : Promise.resolve([]),
    me ? prisma.retroRating.findUnique({ where: { retroId_voterKey: { retroId: retro.id, voterKey: me } }, select: { rating: true } }) : Promise.resolve(null),
    // Carry-over: what the last retro on this project decided, and where it stands.
    prisma.retro.findFirst({
      where: { projectId: retro.projectId, createdAt: { lt: retro.createdAt } },
      orderBy: { createdAt: "desc" },
      select: { title: true, cards: { where: { actionItemId: { not: null } }, select: { actionItem: { select: { id: true, description: true, status: true } } } } },
    }),
  ]);

  const carryOver = (previous?.cards ?? []).map((c) => c.actionItem).filter((a): a is { id: string; description: string; status: string } => !!a);

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-8 space-y-6">
      <header>
        <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{retro.project.name} · Sprint retro</p>
        <h1 className="text-2xl font-semibold text-slate-900">{retro.title}</h1>
      </header>
      <PublicRetroBoard
        token={params.token}
        open={isRetroOpen(retro)}
        expiresAt={retro.expiresAt.toISOString()}
        columns={retro.columns}
        cards={retro.cards.map((c) => ({ id: c.id, column: c.column, text: c.text, authorName: c.authorName, votes: c._count.votes, mine: !!me && c.authorKey === me, hasAction: !!c.actionItemId }))}
        myVotes={myVotes.map((v) => v.cardId)}
        myRating={myRating?.rating ?? null}
        maxVotes={MAX_VOTES_PER_PERSON}
        carryOver={previous ? { title: previous.title, items: carryOver.map((a) => ({ description: a.description, done: a.status === "Done" })) } : null}
      />
    </main>
  );
}
