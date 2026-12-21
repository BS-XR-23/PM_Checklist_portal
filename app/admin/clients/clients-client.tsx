"use client";

import { useState } from "react";
import { useActionTransition } from "@/components/ui/action-errors";
import { useRouter } from "next/navigation";
import { createClientAction, deleteClientAction, mergeClientsAction, removeContactAction, saveContactAction, updateClientAction } from "./actions";
import { errorText } from "@/lib/user-error";

const inputClass = "w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-slate-400";
const buttonClass = "rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50";
const quietButton = "rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50";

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
  return { pending, error, note, run };
}

function Status({ error, note }: { error: string | null; note: string | null }) {
  if (error) return <p className="mt-2 text-xs text-red-600">{error}</p>;
  if (note) return <p className="mt-2 text-xs text-emerald-700">{note}</p>;
  return null;
}

type Counted = { id: string; name: string; projects: number; deals: number; contacts: number };
const uses = (c: Counted) => `${c.projects} project${c.projects === 1 ? "" : "s"}, ${c.deals} deal${c.deals === 1 ? "" : "s"}${c.contacts ? `, ${c.contacts} contact${c.contacts === 1 ? "" : "s"}` : ""}`;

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
          <label key={c.id} className="flex items-center gap-2 text-sm">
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
        onClick={() => {
          const others = clients.filter((c) => c.id !== keep);
          if (!confirm(`Merge ${others.map((c) => `"${c.name}"`).join(", ")} into "${target.name}"? This can't be undone.`)) return;
          run(async () => {
            const r = must(await mergeClientsAction(keep, others.map((c) => c.id)));
            return `Merged. ${r.projects} project(s) and ${r.deals} deal(s) now show "${target.name}".`;
          });
        }}
      >
        {pending ? "Merging…" : `Keep "${target.name}" and merge the others into it`}
      </button>
      <Status error={error} note={note} />
    </div>
  );
}

export function AddClientForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const { pending, error, note, run } = useRun();
  return (
    <form
      className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const { id } = must(await createClientAction({ name, industry }));
          router.push(`/admin/clients/${id}`);
        });
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Client name" aria-label="Client name" required className={inputClass} />
      <input value={industry} onChange={(e) => setIndustry(e.target.value)} placeholder="Industry (optional)" aria-label="Industry" className={inputClass} />
      <button className={buttonClass} disabled={pending}>
        {pending ? "Adding…" : "Add client"}
      </button>
      <div className="sm:col-span-3">
        <Status error={error} note={note} />
      </div>
    </form>
  );
}

export function ClientDetailsForm({ client }: { client: { id: string; name: string; industry: string | null; notes: string | null; linked: number } }) {
  const [name, setName] = useState(client.name);
  const [industry, setIndustry] = useState(client.industry ?? "");
  const [notes, setNotes] = useState(client.notes ?? "");
  const { pending, error, note, run } = useRun();
  const renamed = name.trim() !== client.name;
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          must(await updateClientAction(client.id, { name, industry, notes }));
          return renamed && client.linked ? `Saved. The new name now shows on its ${client.linked} project(s) and deal(s).` : "Saved.";
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-xs font-medium text-slate-600">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} required className={`${inputClass} mt-1`} />
        </label>
        <label className="block text-xs font-medium text-slate-600">
          Industry
          <input value={industry} onChange={(e) => setIndustry(e.target.value)} className={`${inputClass} mt-1`} />
        </label>
      </div>
      {renamed && client.linked > 0 && (
        <p className="text-xs text-amber-700">Renaming changes the client name on its {client.linked} project(s) and deal(s), including reports made from now on.</p>
      )}
      <label className="block text-xs font-medium text-slate-600">
        Notes
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} className={`${inputClass} mt-1`} placeholder="How they like to work, billing contacts, history…" />
      </label>
      <button className={buttonClass} disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      <Status error={error} note={note} />
    </form>
  );
}

type Contact = { id: string; name: string; role: string | null; email: string | null; phone: string | null };

function ContactForm({ clientId, contact, onDone }: { clientId: string; contact?: Contact; onDone: () => void }) {
  const [v, setV] = useState({ name: contact?.name ?? "", role: contact?.role ?? "", email: contact?.email ?? "", phone: contact?.phone ?? "" });
  const { pending, error, run } = useRun();
  const field = (k: keyof typeof v, label: string, type = "text") => (
    <input type={type} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} placeholder={label} aria-label={label} className={inputClass} />
  );
  return (
    <form
      className="grid gap-2 sm:grid-cols-4"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          must(await saveContactAction(clientId, contact?.id ?? null, v));
          onDone();
        });
      }}
    >
      {field("name", "Name")}
      {field("role", "Role (e.g. Product owner)")}
      {field("email", "Email", "email")}
      {field("phone", "Phone")}
      <div className="flex gap-2 sm:col-span-4">
        <button className={buttonClass} disabled={pending}>
          {pending ? "Saving…" : contact ? "Save contact" : "Add contact"}
        </button>
        <button type="button" className={quietButton} onClick={onDone} disabled={pending}>
          Cancel
        </button>
      </div>
      <div className="sm:col-span-4">
        <Status error={error} note={null} />
      </div>
    </form>
  );
}

export function ContactsPanel({ clientId, contacts }: { clientId: string; contacts: Contact[] }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const { pending, error, run } = useRun();
  return (
    <div>
      {contacts.length === 0 && editing !== "new" && <p className="text-sm text-slate-500">No contacts yet.</p>}
      <ul className="divide-y divide-slate-100">
        {contacts.map((c) => (
          <li key={c.id} className="py-2.5">
            {editing === c.id ? (
              <ContactForm clientId={clientId} contact={c} onDone={() => setEditing(null)} />
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="text-sm">
                  <p className="font-medium text-slate-800">
                    {c.name}
                    {c.role && <span className="ml-2 text-xs font-normal text-slate-500">{c.role}</span>}
                  </p>
                  <p className="text-xs text-slate-600">
                    {[c.email ? <a key="e" href={`mailto:${c.email}`} className="text-blue-700 hover:underline">{c.email}</a> : null, c.phone ? <span key="p">{c.phone}</span> : null]
                      .filter(Boolean)
                      .reduce<React.ReactNode[]>((acc, el, i) => (i ? [...acc, " · ", el] : [el]), [])}
                  </p>
                </div>
                <div className="flex gap-3 text-xs">
                  <button type="button" className="text-slate-500 hover:text-slate-800" onClick={() => setEditing(c.id)} disabled={pending}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-slate-400 hover:text-red-600"
                    disabled={pending}
                    onClick={() => confirm(`Remove ${c.name}?`) && run(async () => void must(await removeContactAction(clientId, c.id)))}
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

/** Merge another client (entered under a different name) into this one. */
export function MergeIntoThis({ client, others }: { client: { id: string; name: string }; others: { id: string; name: string }[] }) {
  const [source, setSource] = useState("");
  const { pending, error, note, run } = useRun();
  if (others.length === 0) return <p className="text-sm text-slate-500">There are no other clients.</p>;
  const picked = others.find((o) => o.id === source);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <select value={source} onChange={(e) => setSource(e.target.value)} className={`${inputClass} max-w-xs`} aria-label="Client to merge into this one" disabled={pending}>
          <option value="">Choose a client…</option>
          {others.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={buttonClass}
          disabled={pending || !picked}
          onClick={() =>
            picked &&
            confirm(`Merge "${picked.name}" into "${client.name}"? Its projects, deals and contacts move here and show "${client.name}". This can't be undone.`) &&
            run(async () => {
              const r = must(await mergeClientsAction(client.id, [picked.id]));
              setSource("");
              return `Merged. ${r.projects} project(s) and ${r.deals} deal(s) now show "${client.name}".`;
            })
          }
        >
          {pending ? "Merging…" : "Merge into this client"}
        </button>
      </div>
      <Status error={error} note={note} />
    </div>
  );
}

export function DeleteClientButton({ clientId, name }: { clientId: string; name: string }) {
  const router = useRouter();
  const { pending, error, run } = useRun();
  return (
    <div>
      <button type="button" className="text-sm text-red-600 hover:text-red-800 disabled:opacity-50" disabled={pending} onClick={() =>
          confirm(`Delete "${name}"?`) &&
          run(async () => {
            must(await deleteClientAction(clientId));
            router.push("/admin/clients");
          })
        }
      >
        {pending ? "Deleting…" : "Delete this client"}
      </button>
      <Status error={error} note={null} />
    </div>
  );
}
