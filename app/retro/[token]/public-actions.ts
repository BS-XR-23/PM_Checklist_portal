"use server";

// The public retro page's actions. Anyone with the link can call these, so
// each one re-checks the token and that the retro is still open, and the
// participant is identified only by a random cookie (no account).

import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MAX_CARDS_PER_RETRO, MAX_VOTES_PER_PERSON, cleanCard, cleanRating, isRetroOpen } from "@/lib/retro";
import { UserError } from "@/lib/user-error";

const VOTER_COOKIE = "pm_retro_voter"; // also read by page.tsx
const MAX_CARDS_PER_PERSON = 40;

async function voterKey(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(VOTER_COOKIE)?.value;
  if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) return existing;
  const key = randomBytes(18).toString("base64url");
  jar.set(VOTER_COOKIE, key, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 60, path: "/retro" });
  return key;
}

async function openRetro(token: string) {
  if (typeof token !== "string" || token.length < 20) throw new UserError("This retro link isn't valid.");
  const retro = await prisma.retro.findUnique({ where: { token }, select: { id: true, columns: true, closedAt: true, expiresAt: true } });
  if (!retro) throw new UserError("This retro link isn't valid.");
  if (!isRetroOpen(retro)) throw new UserError("This retro is closed.");
  return retro;
}

export async function addRetroCard(token: string, input: { column: number; text: string; authorName?: string | null }) {
  const retro = await openRetro(token);
  const card = cleanCard(input, retro.columns.length);
  const key = await voterKey();
  const [total, mine] = await Promise.all([
    prisma.retroCard.count({ where: { retroId: retro.id } }),
    prisma.retroCard.count({ where: { retroId: retro.id, authorKey: key } }),
  ]);
  if (total >= MAX_CARDS_PER_RETRO) throw new UserError("This retro is full.");
  if (mine >= MAX_CARDS_PER_PERSON) throw new UserError("You've added a lot of cards already. Talk the rest through in the meeting.");
  await prisma.retroCard.create({ data: { retroId: retro.id, ...card, authorKey: key } });
  revalidatePath(`/retro/${token}`);
}

export async function deleteMyRetroCard(token: string, cardId: string) {
  const retro = await openRetro(token);
  const key = await voterKey();
  // Only the card's author, and only while nobody has turned it into an action item.
  await prisma.retroCard.deleteMany({ where: { id: cardId, retroId: retro.id, authorKey: key, actionItemId: null } });
  revalidatePath(`/retro/${token}`);
}

export async function toggleRetroVote(token: string, cardId: string) {
  const retro = await openRetro(token);
  const key = await voterKey();
  const card = await prisma.retroCard.findFirst({ where: { id: cardId, retroId: retro.id, hidden: false }, select: { id: true } });
  if (!card) throw new UserError("That card is gone.");
  const removed = await prisma.retroVote.deleteMany({ where: { cardId, voterKey: key } });
  if (removed.count === 0) {
    const used = await prisma.retroVote.count({ where: { retroId: retro.id, voterKey: key } });
    if (used >= MAX_VOTES_PER_PERSON) throw new UserError(`You have ${MAX_VOTES_PER_PERSON} votes. Take one back to move it.`);
    try {
      await prisma.retroVote.create({ data: { retroId: retro.id, cardId, voterKey: key } });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    }
  }
  revalidatePath(`/retro/${token}`);
}

export async function rateRetroSprint(token: string, rating: number) {
  const retro = await openRetro(token);
  const value = cleanRating(rating);
  const key = await voterKey();
  await prisma.retroRating.upsert({
    where: { retroId_voterKey: { retroId: retro.id, voterKey: key } },
    create: { retroId: retro.id, voterKey: key, rating: value },
    update: { rating: value },
  });
  revalidatePath(`/retro/${token}`);
}
