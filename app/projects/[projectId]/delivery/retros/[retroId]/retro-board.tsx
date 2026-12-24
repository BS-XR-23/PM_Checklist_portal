"use client";

import { useEffect, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { DEFAULT_OPEN_HOURS } from "@/lib/retro";
import { closeRetro, deleteRetro, reopenRetro, retroCardToActionItem, rotateRetroLink, setRetroCardHidden } from "../retro-actions";
import { errorText } from "@/lib/user-error";
import { confirmAction } from "@/components/ui/confirm-dialog";

type Card = { id: string; column: number; text: string; authorName: string | null; hidden: boolean; votes: number; actionItem: { status: string } | null };

const COLUMN_TINT = ["border-t-good-400", "border-t-warn-400", "border-t-sky-400", "border-t-violet-400", "border-t-risk-400"];
const secondary = "rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary = "rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";

export function RetroBoard({
  projectId,
  retroId,
  link,
  open,
  closed,
  canWrite,
  canAddActions,
  columns,
  ratingAvg,
  ratingCount,
  people,
  cards,
  carryOver,
}: {
  projectId: string;
  retroId: string;
  link: string;
  open: boolean;
  closed: boolean;
  canWrite: boolean;
  canAddActions: boolean;
  columns: string[];
  ratingAvg: number | null;
  ratingCount: number;
  people: { id: string; name: string }[];
  cards: Card[];
  carryOver: { title: string; items: { description: string; status: string; owner: string | null }[] } | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useActionTransition();

  // Live while the team is filling it in.
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [open, router]);

  const run = (fn: () => Promise<void>, after?: () => void) =>
    startTransition(async () => {
      setError(null);
      try {
        await fn();
        after?.();
        router.refresh();
      } catch (e) {
        setError(errorText(e));
      }
    });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          {open ? (
            <>
              <input readOnly value={link} className="min-w-0 flex-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm text-slate-700" onFocus={(e) => e.target.select()} />
              <button
                type="button"
                className={primary}
                onClick={async () => {
                  await navigator.clipboard.writeText(link);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? "Copied" : "Copy link"}
              </button>
            </>
          ) : (
            <p className="flex-1 text-sm text-slate-600">{closed ? "This retro is closed; the link no longer works." : "The link has expired."}</p>
          )}
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              {open && (
                <button type="button" className={secondary} disabled={pending} onClick={() => void confirmAction("Close this retro? The link stops working and the summary is saved.").then((ok) => ok && run(() => closeRetro(retroId)))}>
                  Close retro
                </button>
              )}
              {!open && (
                <button type="button" className={secondary} disabled={pending} onClick={() => run(() => reopenRetro(retroId, DEFAULT_OPEN_HOURS))}>
                  Reopen for {DEFAULT_OPEN_HOURS} hours
                </button>
              )}
              {open && (
                <button type="button" className={secondary} disabled={pending} onClick={() => void confirmAction("Make a new link? The current link stops working.").then((ok) => ok && run(() => rotateRetroLink(retroId)))}>
                  New link
                </button>
              )}
              <button
                type="button"
                className="rounded-md px-3 py-1.5 text-sm font-medium text-slate-400 hover:text-risk-600 disabled:opacity-50"
                disabled={pending}
                onClick={() => void confirmAction("Delete this retro and its cards? Action items made from it stay.").then((ok) => ok && run(() => deleteRetro(retroId), () => router.push(`/projects/${projectId}/delivery/retros`)))}
              >
                Delete
              </button>
            </div>
          )}
        </div>
        <p className="text-xs text-slate-500">
          {cards.filter((c) => !c.hidden).length} card(s) · sprint rating {ratingAvg == null ? "—" : `${ratingAvg.toFixed(1)}/5`} from {ratingCount} {ratingCount === 1 ? "person" : "people"}
          {open ? " · updates every 10 seconds" : ""}
        </p>
        {error && <p className="text-sm text-risk-600">{error}</p>}
      </section>

      {carryOver && carryOver.items.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-800">Actions from last retro ({carryOver.title})</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {carryOver.items.map((a, i) => (
              <li key={i} className={clsx(a.status === "Done" ? "text-slate-400 line-through" : "text-slate-700")}>
                {a.status === "Done" ? "✓" : "○"} {a.description}
                {a.owner ? <span className="text-slate-400"> — {a.owner}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        {columns.map((label, col) => {
          const colCards = cards.filter((c) => c.column === col).sort((a, b) => b.votes - a.votes);
          return (
            <section key={col} className={clsx("rounded-lg border border-slate-200 border-t-4 bg-white p-3 space-y-2", COLUMN_TINT[col % COLUMN_TINT.length])}>
              <h2 className="text-sm font-semibold text-slate-800">
                {label} <span className="font-normal text-slate-400">({colCards.filter((c) => !c.hidden).length})</span>
              </h2>
              {colCards.length === 0 && <p className="text-xs text-slate-400">No cards yet.</p>}
              <ul className="space-y-2">
                {colCards.map((c) => (
                  <BoardCard key={c.id} card={c} canWrite={canWrite} canAddActions={canAddActions} people={people} pending={pending} run={run} />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function BoardCard({
  card,
  canWrite,
  canAddActions,
  people,
  pending,
  run,
}: {
  card: Card;
  canWrite: boolean;
  canAddActions: boolean;
  people: { id: string; name: string }[];
  pending: boolean;
  run: (fn: () => Promise<void>, after?: () => void) => void;
}) {
  const [making, setMaking] = useState(false);
  const [description, setDescription] = useState(card.text);
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");

  return (
    <li className={clsx("rounded-md border p-2 text-sm", card.hidden ? "border-dashed border-slate-300 bg-white opacity-60" : "border-slate-200 bg-slate-50")}>
      <p className="whitespace-pre-wrap text-slate-800">{card.text}</p>
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {card.authorName ?? "Anonymous"} · ▲ {card.votes}
          {card.hidden ? " · hidden" : ""}
        </span>
        <span className="flex items-center gap-2">
          {card.actionItem ? (
            <span className={clsx("rounded-full px-2 py-0.5 font-medium", card.actionItem.status === "Done" ? "bg-good-50 text-good-700" : "bg-brand-50 text-brand-700")}>
              Action item · {card.actionItem.status}
            </span>
          ) : (
            canAddActions &&
            !card.hidden && (
              <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => setMaking((m) => !m)}>
                Make action item
              </button>
            )
          )}
          {canWrite && (
            <button type="button" className="hover:text-slate-800" disabled={pending} onClick={() => run(() => setRetroCardHidden(card.id, !card.hidden))}>
              {card.hidden ? "Show" : "Hide"}
            </button>
          )}
        </span>
      </div>
      {making && (
        <div className="mt-2 space-y-2 border-t border-slate-200 pt-2">
          <textarea className="w-full rounded-md border border-slate-300 px-2 py-1 text-sm" value={description} onChange={(e) => setDescription(e.target.value)} />
          <div className="flex gap-2">
            <select className="min-w-0 flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">No owner yet</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input type="date" className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={due} onChange={(e) => setDue(e.target.value)} title="Due date (default: a week from today)" />
          </div>
          <button
            type="button"
            className="rounded-xl bg-brand-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
            disabled={pending || !description.trim()}
            onClick={() => run(() => retroCardToActionItem(card.id, { description, ownerPersonId: owner || null, dueDate: due || null }), () => setMaking(false))}
          >
            Add to action items
          </button>
        </div>
      )}
    </li>
  );
}
