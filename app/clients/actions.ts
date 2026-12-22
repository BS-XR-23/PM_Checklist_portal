"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireUser, type CurrentUser } from "@/lib/rbac";
import { canEditClients, canManageClients } from "@/lib/client-summary";
import { createClient, deleteClient, mergeClients, removeContact, saveContact, updateClient } from "@/lib/clients";
import type { ContactInput } from "@/lib/client-core";

// Editing clients (roadmap P1.1), on the Clients list and a client's page.
// Adding clients and keeping contacts and notes: Super Admin, Admin and PM
// (canEditClients). Renaming, merging and deleting, which change every
// project and deal of the client: Super Admin only (canManageClients). Every
// change is in the Audit Log. Each action returns its result instead of
// throwing: a production build hides thrown messages, and these ("There's
// already a client called …") are meant for the person.

export type ClientActionResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };

async function guarded<T extends object>(level: "edit" | "manage", fn: (user: CurrentUser) => Promise<T>): Promise<ClientActionResult<T>> {
  const user = await requireUser();
  if (level === "manage" && !canManageClients(user.role)) return { ok: false, message: "Only a Super Admin can rename, merge or delete clients." };
  if (level === "edit" && !canEditClients(user.role)) return { ok: false, message: "Only a PM, an Admin or a Super Admin can add clients or change their contacts and notes." };
  try {
    return { ok: true, ...(await fn(user)) };
  } catch (err) {
    // Database errors can carry internals; the rules' own messages are for the person.
    const internal =
      err instanceof Prisma.PrismaClientKnownRequestError ||
      err instanceof Prisma.PrismaClientUnknownRequestError ||
      err instanceof Prisma.PrismaClientValidationError ||
      err instanceof Prisma.PrismaClientInitializationError ||
      err instanceof Prisma.PrismaClientRustPanicError;
    if (internal || !(err instanceof Error)) {
      console.error("[clients] action failed", err);
      return { ok: false, message: err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025" ? "That client no longer exists. Reload the page." : "Something went wrong. Try again." };
    }
    return { ok: false, message: err.message };
  }
}

// Names are copied onto projects and deals, which show on these pages.
function revalidateClientViews(id?: string) {
  revalidatePath("/clients");
  if (id) revalidatePath(`/clients/${id}`);
  revalidatePath("/projects", "layout");
  revalidatePath("/presales", "layout");
  revalidatePath("/portfolio");
}

export async function createClientAction(input: { name: string; industry: string; differentCompany?: boolean }) {
  return guarded("edit", async (user) => {
    const row = await createClient(input, user);
    revalidatePath("/clients");
    return row;
  });
}

/** Name and industry: Super Admin only, since a rename shows on every project and deal of the client. */
export async function updateClientAction(id: string, input: { name?: string; industry?: string }) {
  return guarded("manage", async (user) => {
    await updateClient(id, { name: input.name, industry: input.industry }, user);
    revalidateClientViews(id);
    return {};
  });
}

export async function saveClientNotesAction(id: string, notes: string) {
  return guarded("edit", async (user) => {
    await updateClient(id, { notes }, user);
    revalidatePath(`/clients/${id}`);
    return {};
  });
}

export async function deleteClientAction(id: string) {
  return guarded("manage", async (user) => {
    await deleteClient(id, user);
    revalidatePath("/clients");
    return {};
  });
}

export async function mergeClientsAction(targetId: string, sourceIds: string[]) {
  return guarded("manage", async (user) => {
    const r = await mergeClients(targetId, sourceIds, user);
    revalidateClientViews(targetId);
    return r;
  });
}

export async function saveContactAction(clientId: string, contactId: string | null, input: ContactInput) {
  return guarded("edit", async (user) => {
    await saveContact(clientId, contactId, input, user);
    revalidatePath(`/clients/${clientId}`);
    return {};
  });
}

export async function removeContactAction(clientId: string, contactId: string) {
  return guarded("edit", async (user) => {
    await removeContact(clientId, contactId, user);
    revalidatePath(`/clients/${clientId}`);
    return {};
  });
}
