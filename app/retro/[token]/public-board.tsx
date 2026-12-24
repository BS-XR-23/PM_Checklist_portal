"use client";

import { useEffect, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { addRetroCard, deleteMyRetroCard, rateRetroSprint, toggleRetroVote } from "./public-actions";
import { errorText } from "@/lib/user-error";

type Card = { id: string; column: number; text: string; authorName: string | null; votes: number; mine: boolean; hasAction: boolean };

const COLUMN_TINT = ["border-t-emerald-400", "border-t-amber-400", "border-t-sky-400", "border-t-violet-400", "border-t-risk-400"];
const NAME_KEY = "pm-retro-name";

export function PublicRetroBoard({
  token,
  open,
  expiresAt,
  columns,
  cards,
  myVotes,
  myRating,
  maxVotes,
  carryOver,
}: {
  token: string;
  open: boolean;
  expiresAt: string;
  columns: string[];
  cards: Card[];
  myVotes: string[];
  myRating: number | null;
  maxVotes: number;
  carryOver: { title: string; items: { description: string; done: boolean }[] } | null;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const votesLeft = maxVotes - myVotes.length;

  // Remember the name between visits; refresh every 10 s to see others' cards.
  useEffect(() => {
    setName(localStorage.getItem(NAME_KEY) ?? "");
  }, []);
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [open, router]);

  const run = (fn: () => Promise<void>) =>
    startTransition(async () => {
      setError(null);
      try {
        await fn();
        router.refresh();
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <div className="space-y-6">
      {!open ? (
        <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">This retro is closed. Thanks for taking part — your PM has the results.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-4 rounded-lg border border-slate-200 bg-white p-4">
          <label className="text-sm">
            <span className="block text-xs font-medium text-slate-600 mb-1">Your name (optional — leave blank to stay anonymous)</span>
            <input
              className="w-64 rounded-md border border-slate-300 px-3 py-2 text-sm"
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
                localStorage.setItem(NAME_KEY, e.target.value);
              }}
            />
          </label>
          <div className="text-sm">
            <span className="block text-xs font-medium text-slate-600 mb-1">How did this sprint feel?</span>
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => rateRetroSprint(token, n))}
                  className={clsx("h-9 w-9 rounded-md border text-sm font-medium", myRating === n ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50")}
                  aria-label={`${n} out of 5`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500">
            {votesLeft} of {maxVotes} votes left · open until <span suppressHydrationWarning>{new Date(expiresAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
          </p>
        </div>
      )}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {carryOver && carryOver.items.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-800">Actions from last retro ({carryOver.title})</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {carryOver.items.map((a, i) => (
              <li key={i} className={clsx(a.done ? "text-slate-400 line-through" : "text-slate-700")}>
                {a.done ? "✓" : "○"} {a.description}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(220px, 1fr))` }}>
        {columns.map((label, col) => (
          <Column
            key={col}
            label={label}
            tint={COLUMN_TINT[col % COLUMN_TINT.length]}
            cards={cards.filter((c) => c.column === col)}
            open={open}
            pending={pending}
            myVotes={myVotes}
            votesLeft={votesLeft}
            onAdd={(text) => run(() => addRetroCard(token, { column: col, text, authorName: name }))}
            onVote={(id) => run(() => toggleRetroVote(token, id))}
            onDelete={(id) => run(() => deleteMyRetroCard(token, id))}
          />
        ))}
      </div>
    </div>
  );
}

function Column({
  label,
  tint,
  cards,
  open,
  pending,
  myVotes,
  votesLeft,
  onAdd,
  onVote,
  onDelete,
}: {
  label: string;
  tint: string;
  cards: Card[];
  open: boolean;
  pending: boolean;
  myVotes: string[];
  votesLeft: number;
  onAdd: (text: string) => void;
  onVote: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <section className={clsx("rounded-lg border border-slate-200 border-t-4 bg-white p-3 space-y-3", tint)}>
      <h2 className="text-sm font-semibold text-slate-800">
        {label} <span className="font-normal text-slate-400">({cards.length})</span>
      </h2>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            onAdd(text);
            setText("");
          }}
          className="space-y-2"
        >
          <textarea
            className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm min-h-[60px]"
            placeholder="Add a card…"
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) (e.currentTarget.form as HTMLFormElement).requestSubmit();
            }}
          />
          <button type="submit" disabled={pending || !text.trim()} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
            Add
          </button>
        </form>
      )}
      <ul className="space-y-2">
        {cards.map((c) => {
          const voted = myVotes.includes(c.id);
          return (
            <li key={c.id} className="rounded-md border border-slate-200 bg-slate-50 p-2 text-sm">
              <p className="whitespace-pre-wrap text-slate-800">{c.text}</p>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                <span>{c.authorName ?? "Anonymous"}{c.hasAction ? " · action item" : ""}</span>
                <span className="flex items-center gap-2">
                  {open && c.mine && !c.hasAction && (
                    <button type="button" className="hover:text-red-600" disabled={pending} onClick={() => onDelete(c.id)}>
                      Delete
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!open || pending || (!voted && votesLeft <= 0)}
                    onClick={() => onVote(c.id)}
                    className={clsx("rounded-full px-2 py-0.5 font-medium", voted ? "bg-slate-900 text-white" : "bg-white border border-slate-300 text-slate-600 disabled:opacity-50")}
                    aria-pressed={voted}
                    title={voted ? "Take your vote back" : "Vote for this"}
                  >
                    ▲ {c.votes}
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
