"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import clsx from "clsx";
import { clientNameKey, looseClientKey } from "@/lib/client-core";
import { errorText } from "@/lib/user-error";

// The client field on the new-project and new-deal forms and the deal page
// (roadmap P1.1). Suggests the existing clients as you type; a name that
// isn't one of them adds a new client when saved (lib/clients.ts
// linkClient), and one that looks like an existing client ("ACME Ltd" when
// "Acme" exists) offers that client instead, so duplicates aren't made by
// accident.

function useClientMatch(value: string, names: string[]) {
  return useMemo(() => {
    const key = clientNameKey(value);
    if (!key) return { kind: "empty" as const };
    const exact = names.find((n) => clientNameKey(n) === key);
    if (exact) return { kind: "existing" as const, name: exact };
    const loose = looseClientKey(value);
    const similar = loose ? names.filter((n) => looseClientKey(n) === loose).slice(0, 3) : [];
    return { kind: "new" as const, similar };
  }, [value, names]);
}

function MatchHint({ match, onPick }: { match: ReturnType<typeof useClientMatch>; onPick: (name: string) => void }) {
  if (match.kind === "empty") return null;
  if (match.kind === "existing") return <p className="mt-1 text-xs text-slate-500">Existing client: {match.name}</p>;
  return (
    <p className="mt-1 text-xs text-amber-700">
      New client: it will be added to the client list.
      {match.similar.length > 0 && (
        <>
          {" "}Did you mean{" "}
          {match.similar.map((n, i) => (
            <span key={n}>
              {i > 0 && " or "}
              {/* mousedown kept from the input, so it doesn't lose focus and save the typed name first */}
              <button type="button" className="font-medium underline hover:text-amber-900" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(n)}>
                {n}
              </button>
            </span>
          ))}
          ?
        </>
      )}
    </p>
  );
}

/** For a form: submits its value as `name` (default "client"). */
export function ClientPicker({ names, name = "client", defaultValue = "", className, placeholder }: { names: string[]; name?: string; defaultValue?: string; className?: string; placeholder?: string }) {
  const [value, setValue] = useState(defaultValue);
  const listId = useId();
  const match = useClientMatch(value, names);
  return (
    <div>
      <input name={name} value={value} onChange={(e) => setValue(e.target.value)} list={listId} autoComplete="off" className={className} placeholder={placeholder} />
      <datalist id={listId}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <MatchHint match={match} onPick={setValue} />
    </div>
  );
}

/** For an inline field: saves on Enter or when it loses focus. */
export function InlineClientPicker({ value, names, onSave, placeholder }: { value: string; names: string[]; onSave: (value: string) => Promise<void>; placeholder?: string }) {
  const [draft, setDraft] = useState(value);
  const [saved, setSaved] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useActionTransition();
  const listId = useId();
  const match = useClientMatch(draft, names);
  // The saved name can differ from what was typed ("acme" is stored as "Acme").
  useEffect(() => {
    setDraft(value);
    setSaved(value);
  }, [value]);
  const commit = (next: string) => {
    if (next.trim() === saved.trim()) return;
    setError(null);
    startTransition(async () => {
      try {
        await onSave(next);
        setSaved(next);
      } catch (err) {
        setError(errorText(err, "Failed to save."));
        setDraft(saved);
      }
    });
  };
  return (
    <div>
      <input
        value={draft}
        list={listId}
        autoComplete="off"
        disabled={pending}
        placeholder={placeholder}
        title={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(saved);
        }}
        className={clsx(
          "w-full min-w-0 truncate bg-transparent text-sm px-1.5 py-1 rounded border border-slate-200 hover:border-slate-300 hover:bg-slate-100 focus:bg-white focus:outline-none focus:ring-1 focus:ring-slate-400 disabled:opacity-50",
          error && "border-red-400 focus:ring-red-400"
        )}
      />
      <datalist id={listId}>
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      {draft.trim() !== saved.trim() && <MatchHint match={match} onPick={(n) => { setDraft(n); commit(n); }} />}
      {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}
