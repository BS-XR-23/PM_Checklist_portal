"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { requireUser, type CurrentUser } from "@/lib/rbac";
import { createClient, deleteClient, mergeClients, removeContact, saveContact, updateClient } from "@/lib/clients";
import type { ContactInput } from "@/lib/client-core";

// Admin → Clients (roadmap P1.1). Super Admin only, like the other portal-wide
// settings; every change is in the Audit Log. Each action returns its result
// instead of throwing: a production build hides thrown messages, and these
// ("There's already a client called …") are meant for the person.

export type ClientActionResult<T = object> = ({ ok: true } & T) | { ok: false; message: string };

async function guarded<T extends object>(fn: (user: CurrentUser) => Promise<T>): Promise<ClientActionResult<T>> {
  const user = await requireUser();
  if (user.role !== "ADMIN") return { ok: false, message: "Only a Super Admin can manage clients." };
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
  revalidatePath("/admin/clients");
  if (id) revalidatePath(`/admin/clients/${id}`);
  revalidatePath("/projects", "layout");
  revalidatePath("/presales", "layout");
  revalidatePath("/portfolio");
}

export async function createClientAction(input: { name: string; industry: string }) {
  return guarded(async (user) => {
    const row = await createClient(input, user);
    revalidatePath("/admin/clients");
    return row;
  });
}

export async function updateClientAction(id: string, input: { name?: string; industry?: string; notes?: string }) {
  return guarded(async (user) => {
    await updateClient(id, input, user);
    revalidateClientViews(id);
    return {};
  });
}

export async function deleteClientAction(id: string) {
  return guarded(async (user) => {
    await deleteClient(id, user);
    revalidatePath("/admin/clients");
    return {};
  });
}

export async function mergeClientsAction(targetId: string, sourceIds: string[]) {
  return guarded(async (user) => {
    const r = await mergeClients(targetId, sourceIds, user);
    revalidateClientViews(targetId);
    return r;
  });
}

export async function saveContactAction(clientId: string, contactId: string | null, input: ContactInput) {
  return guarded(async (user) => {
    await saveContact(clientId, contactId, input, user);
    revalidatePath(`/admin/clients/${clientId}`);
    return {};
  });
}

export async function removeContactAction(clientId: string, contactId: string) {
  return guarded(async (user) => {
    await removeContact(clientId, contactId, user);
    revalidatePath(`/admin/clients/${clientId}`);
    return {};
  });
}
