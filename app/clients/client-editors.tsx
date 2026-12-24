"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionTransition } from "@/components/ui/action-errors";
import { RowActionsMenu } from "@/components/ui/row-actions-menu";
import { errorText } from "@/lib/user-error";
import { clientNameKey, similarClientNames } from "@/lib/client-core";
import { createClientAction, deleteClientAction, mergeClientsAction, removeContactAction, saveClientNotesAction, saveContactAction, updateClientAction } from "./actions";
import { DIALOG_BACKDROP, PRIMARY_BUTTON } from "@/components/ui/dashboard";
import { confirmAction } from "@/components/ui/confirm-dialog";

// Editing clients on the Clients list and a client's page. Adding clients,
// contacts and notes: Super Admin, Admin and PM; renaming, merging and
// deleting: Super Admin. The pages show each control only to those roles, and
// every action checks again (actions.ts).

const inputClass = "w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
// Primary actions are brand blue (tailwind.config.ts color rules).
const buttonClass = "rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50";
const quietButton = "rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The actions return { ok, message } (see actions.ts); a refusal becomes an error shown under the form. */
function must<T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> {
  if (!r.ok) throw new Error((r as unknown as { message: string }).message);
  return r as Extract<T, { ok: true }>;
}

function useRun() {
  const [pending, start] = useActionTransition();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = (fn: () => Promise<string | void>) => {
    setError(null);
    setNote(null);
    start(async () => {
      try {
        const n = await fn();
        if (n) setNote(n);
      } catch (err) {
        setError(errorText(err));
      }
    });
  };
  return { pending, error, note, run, clear: () => (setError(null), setNote(null)) };
}

function Status({ error, note }: { error: string | null; note: string | null }) {
  if (error)
    return (
      <p role="alert" className="mt-2 text-xs text-risk-600">
        {error}
      </p>
    );
  if (note)
    return (
      <p role="status" className="mt-2 text-xs text-good-700">
        {note}
      </p>
    );
  return null;
}

/** A centred dialog; Escape or a click outside closes it unless something is saving. */
function Modal({ title, onClose, busy, children }: { title: string; onClose: () => void; busy?: boolean; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);
  return (
    <div className={DIALOG_BACKDROP} onClick={() => !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="m-auto w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-base font-semibold text-slate-900">{title}</h3>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------

type Counted = { id: string; name: string; projects: number; deals: number; contacts: number };
const uses = (c: Counted) => `${plural(c.projects, "project")}, ${plural(c.deals, "deal")}${c.contacts ? `, ${plural(c.contacts, "contact")}` : ""}`;

/** One group of likely duplicates: pick the name to keep, then merge the rest into it. */
export function DuplicateGroup({ clients }: { clients: Counted[] }) {
  // Default to the one used most.
  const [keep, setKeep] = useState(() => [...clients].sort((a, b) => b.projects + b.deals - (a.projects + a.deals))[0].id);
  const { pending, error, note, run } = useRun();
  const target = clients.find((c) => c.id === keep)!;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="space-y-1">
        {clients.map((c) => (
          <label key={c.id} className="flex flex-wrap items-center gap-x-2 text-sm">
            <input type="radio" checked={keep === c.id} onChange={() => setKeep(c.id)} disabled={pending} />
            <span className="font-medium text-slate-800">{c.name}</span>
            <span className="text-xs text-slate-500">{uses(c)}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        className={`${buttonClass} mt-2`}
        disabled={pending}
        onClick={async () => {
          const others = clients.filter((c) => c.id !== keep);
          if (!(await confirmAction(`Merge ${others.map((c) => `"${c.name}"`).join(", ")} into "${target.name}"? This can't be undone.`))) return;
          run(async () => {
            const r = must(await mergeClientsAction(keep, others.map((c) => c.id)));
            return `Merged. ${plural(r.projects, "project")} and ${plural(r.deals, "deal")} now show "${target.name}".`;
          });
        }}
      >
        {pending ? "Merging…" : `Keep "${target.name}" and merge the others into it`}
      </button>
      <Status error={error} note={note} />
    </div>
  );
}

/**
 * "Add client": usually not needed, since typing a new client on a project or
 * deal adds it. Names that look like an existing client are listed as you
 * type; saving one needs "It's a different company" ticked.
 */
export function AddClientButton({ clients }: { clients: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [different, setDifferent] = useState(false);
  const { pending, error, run, clear } = useRun();
  const names = useMemo(() => clients.map((c) => c.name), [clients]);
  const similar = useMemo(() => similarClientNames(name, names).map((n) => clients.find((c) => c.name === n)!), [name, names, clients]);
  const exact = name.trim() ? clients.find((c) => clientNameKey(c.name) === clientNameKey(name)) : undefined;
  const close = () => {
    setOpen(false);
    setName("");
    setIndustry("");
    setDifferent(false);
    clear();
  };
  return (
    <>
      <button
        type="button"
        className={PRIMARY_BUTTON}
        onClick={() => setOpen(true)}
      >
        <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add client
      </button>
      {open && (
        <Modal title="Add a client" onClose={close} busy={pending}>
          <p className="mb-3 text-xs text-slate-500">Usually not needed: typing a new client on a project or deal adds it. Use this to set one up before its first deal.</p>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const { id } = must(await createClientAction({ name, industry, differentCompany: different }));
                router.push(`/clients/${id}`);
              });
            }}
          >
            <label className="block text-xs font-medium text-slate-600">
              Name
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setDifferent(false);
                }}
                required
                autoFocus
                aria-describedby="new-client-match"
                className={`${inputClass} mt-1`}
              />
            </label>
            <div id="new-client-match" aria-live="polite">
              {exact ? (
                <p className="text-xs text-risk-700">
                  There&apos;s already a client called{" "}
                  <Link href={`/clients/${exact.id}`} className="font-medium underline">
                    {exact.name}
                  </Link>
                  .
                </p>
              ) : similar.length > 0 ? (
                <div className="rounded-md border border-warn-200 bg-warn-50 p-2.5 text-xs text-warn-900">
                  <p className="font-medium">This looks like an existing client:</p>
                  <ul className="mt-1 space-y-0.5">
                    {similar.map((c) => (
                      <li key={c.id}>
                        <Link href={`/clients/${c.id}`} className="font-medium underline hover:text-warn-950">
                          {c.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2 flex items-center gap-2">
                    <input type="checkbox" checked={different} onChange={(e) => setDifferent(e.target.checked)} />
                    It&apos;s a different company: add it anyway
                  </label>
                </div>
              ) : null}
            </div>
            <label className="block text-xs font-medium text-slate-600">
              Industry <span className="font-normal text-slate-400">(optional)</span>
              <input value={industry} onChange={(e) => setIndustry(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            <Status error={error} note={null} />
            <div className="flex justify-end gap-2">
              <button type="button" className={quietButton} onClick={close} disabled={pending}>
                Cancel
              </button>
              <button className={buttonClass} disabled={pending || !!exact || (similar.length > 0 && !different)}>
                {pending ? "Adding…" : "Add client"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// A client's page
// ---------------------------------------------------------------------------

type ClientInfo = { id: string; name: string; industry: string | null; linked: number };

/** "Edit": name and industry. A rename shows on every project and deal of the client. */
export function EditClientButton({ client }: { client: ClientInfo }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(client.name);
  const [industry, setIndustry] = useState(client.industry ?? "");
  const { pending, error, run, clear } = useRun();
  const renamed = name.trim() !== client.name;
  const close = () => {
    setOpen(false);
    setName(client.name);
    setIndustry(client.industry ?? "");
    clear();
  };
  return (
    <>
      <button type="button" className={quietButton} onClick={() => setOpen(true)}>
        Edit
      </button>
      {open && (
        <Modal title="Edit client" onClose={close} busy={pending}>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                must(await updateClientAction(client.id, { name, industry }));
                setOpen(false);
                router.refresh();
              });
            }}
          >
            <label className="block text-xs font-medium text-slate-600">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus className={`${inputClass} mt-1`} />
            </label>
            <label className="block text-xs font-medium text-slate-600">
              Industry
              <input value={industry} onChange={(e) => setIndustry(e.target.value)} className={`${inputClass} mt-1`} />
            </label>
            {renamed && client.linked > 0 && (
              <p className="text-xs text-warn-700">
                Renaming changes the client name on its {client.linked === 1 ? "project or deal" : `${client.linked} projects and deals`}, including reports made from now on.
              </p>
            )}
            <Status error={error} note={null} />
            <div className="flex justify-end gap-2">
              <button type="button" className={quietButton} onClick={close} disabled={pending}>
                Cancel
              </button>
              <button className={buttonClass} disabled={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

/** The "⋯" menu: merge another client into this one, and delete a client with nothing linked to it. */
export function ClientMenu({ client, others }: { client: ClientInfo; others: { id: string; name: string }[] }) {
  const router = useRouter();
  const [merging, setMerging] = useState(false);
  const [source, setSource] = useState("");
  const { pending, error, run, clear } = useRun();
  const picked = others.find((o) => o.id === source);
  const close = () => {
    setMerging(false);
    setSource("");
    clear();
  };
  return (
    <>
      <RowActionsMenu
        actions={[
          { label: "Merge another client into this…", onClick: async () => setMerging(true) },
          ...(client.linked === 0
            ? [
                {
                  label: "Delete client",
                  danger: true,
                  confirmMessage: `Delete "${client.name}"? It has no projects or deals.`,
                  onClick: async () => {
                    must(await deleteClientAction(client.id));
                    router.push("/clients");
                  },
                },
              ]
            : []),
        ]}
      />
      {merging && (
        <Modal title={`Merge into "${client.name}"`} onClose={close} busy={pending}>
          <p className="mb-3 text-xs text-slate-500">
            For the same company entered under another name. Its projects, deals and contacts move here and show &quot;{client.name}&quot;; its notes are added to these. This can&apos;t be undone.
          </p>
          {others.length === 0 ? (
            <p className="text-sm text-slate-500">There are no other clients.</p>
          ) : (
            <label className="block text-xs font-medium text-slate-600">
              Client to merge into this one
              <select value={source} onChange={(e) => setSource(e.target.value)} className={`${inputClass} mt-1`} disabled={pending} autoFocus>
                <option value="">Choose a client…</option>
                {others.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Status error={error} note={null} />
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={quietButton} onClick={close} disabled={pending}>
              Cancel
            </button>
            <button
              type="button"
              className={buttonClass}
              disabled={pending || !picked}
              onClick={() =>
                picked &&
                run(async () => {
                  must(await mergeClientsAction(client.id, [picked.id]));
                  close();
                  router.refresh();
                })
              }
            >
              {pending ? "Merging…" : picked ? `Merge "${picked.name}"` : "Merge"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

/** The client's notes, edited where they're shown. */
export function NotesEditor({ clientId, notes }: { clientId: string; notes: string | null }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(notes ?? "");
  const { pending, error, run, clear } = useRun();
  if (!editing)
    return (
      <div>
        {notes ? <p className="whitespace-pre-wrap text-sm text-slate-700">{notes}</p> : <p className="text-sm text-slate-400">How they like to work, billing contacts, history: nothing written yet.</p>}
        <button type="button" className={`${quietButton} mt-3`} onClick={() => setEditing(true)}>
          {notes ? "Edit notes" : "+ Add notes"}
        </button>
      </div>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          must(await saveClientNotesAction(clientId, text));
          setEditing(false);
          router.refresh();
        });
      }}
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} autoFocus aria-label="Notes" className={inputClass} placeholder="How they like to work, billing contacts, history…" />
      <Status error={error} note={null} />
      <div className="mt-2 flex gap-2">
        <button className={buttonClass} disabled={pending}>
          {pending ? "Saving…" : "Save notes"}
        </button>
        <button
          type="button"
          className={quietButton}
          disabled={pending}
          onClick={() => {
            setEditing(false);
            setText(notes ?? "");
            clear();
          }}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

type Contact = { id: string; name: string; role: string | null; email: string | null; phone: string | null };

function ContactForm({ clientId, contact, onDone }: { clientId: string; contact?: Contact; onDone: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({ name: contact?.name ?? "", role: contact?.role ?? "", email: contact?.email ?? "", phone: contact?.phone ?? "" });
  const { pending, error, run } = useRun();
  const field = (k: keyof typeof v, label: string, type = "text", first = false) => (
    <input type={type} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={label} aria-label={label} autoFocus={first} className={inputClass} />
  );
  return (
    <form
      className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          must(await saveContactAction(clientId, contact?.id ?? null, v));
          onDone();
          router.refresh();
        });
      }}
    >
      {field("name", "Name", "text", true)}
      {field("role", "Role (e.g. Product owner)")}
      {field("email", "Email", "email")}
      {field("phone", "Phone")}
      <div className="sm:col-span-2">
        <Status error={error} note={null} />
      </div>
      <div className="flex gap-2 sm:col-span-2">
        <button className={buttonClass} disabled={pending}>
          {pending ? "Saving…" : contact ? "Save contact" : "Add contact"}
        </button>
        <button type="button" className={quietButton} onClick={onDone} disabled={pending}>
          Cancel
        </button>
      </div>
    </form>
  );
}

export function ContactLine({ c }: { c: Contact }) {
  return (
    <div className="min-w-0 text-sm">
      <p className="font-medium text-slate-800">
        {c.name}
        {c.role && <span className="ml-2 text-xs font-normal text-slate-500">{c.role}</span>}
      </p>
      {(c.email || c.phone) && (
        <p className="break-words text-xs text-slate-600">
          {c.email && (
            <a href={`mailto:${c.email}`} className="text-brand-700 hover:underline">
              {c.email}
            </a>
          )}
          {c.email && c.phone && " · "}
          {c.phone && <a href={`tel:${c.phone.replace(/\s+/g, "")}`}>{c.phone}</a>}
        </p>
      )}
    </div>
  );
}

/** Contacts, added and edited where they're shown. */
export function ContactsPanel({ clientId, contacts }: { clientId: string; contacts: Contact[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const { pending, error, run } = useRun();
  return (
    <div>
      {contacts.length === 0 && editing !== "new" && <p className="text-sm text-slate-400">No contacts yet: the people you work with at the client.</p>}
      <ul className="divide-y divide-slate-100">
        {contacts.map((c) => (
          <li key={c.id} className="py-2.5">
            {editing === c.id ? (
              <ContactForm clientId={clientId} contact={c} onDone={() => setEditing(null)} />
            ) : (
              <div className="flex items-start justify-between gap-2">
                <ContactLine c={c} />
                <div className="flex shrink-0 gap-3 text-xs">
                  <button type="button" className="text-slate-500 hover:text-slate-800" onClick={() => setEditing(c.id)} disabled={pending} aria-label={`Edit ${c.name}`}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-slate-400 hover:text-risk-600"
                    disabled={pending}
                    aria-label={`Remove ${c.name}`}
                    onClick={() =>
                      void confirmAction(`Remove ${c.name}?`).then(
                        (ok) =>
                          ok &&
                          run(async () => {
                            must(await removeContactAction(clientId, c.id));
                            router.refresh();
                          })
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing === "new" ? (
        <div className="mt-2">
          <ContactForm clientId={clientId} onDone={() => setEditing(null)} />
        </div>
      ) : (
        <button type="button" className={`${quietButton} mt-2`} onClick={() => setEditing("new")}>
          + Add contact
        </button>
      )}
      <Status error={error} note={null} />
    </div>
  );
}
