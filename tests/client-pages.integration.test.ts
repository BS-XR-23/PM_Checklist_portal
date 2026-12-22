// Editing clients on the client pages against a database: Super Admin, Admin
// and PM add clients and keep contacts and notes; only Super Admin renames,
// merges and deletes; a name like an existing client needs confirming; a
// client with work can't be deleted, and a merge moves the work.
// Same mocking as tests/code-reviews.integration.test.ts. Names avoid the words
// "client" and "acme": other tests leave "[TEST] Client" and "[TEST] Acme Co"
// behind, and a new name like those would need confirming.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let currentSessionUserId: string | null = null;
vi.mock("next-auth", () => ({
  getServerSession: () => Promise.resolve(currentSessionUserId ? { user: { id: currentSessionUserId } } : null),
}));

describe("client pages: editing", () => {
  const stamp = Date.now();
  const users: Record<"admin" | "tpm" | "pm" | "mgmt", string> = { admin: "", tpm: "", pm: "", mgmt: "" };
  const clients: string[] = [];
  let projectId = "";
  const actions = () => import("@/app/clients/actions");

  beforeAll(async () => {
    for (const [key, role] of [["admin", "ADMIN"], ["tpm", "TPM"], ["pm", "PM"], ["mgmt", "PROGRAM_MANAGER"]] as const) {
      users[key] = (await prisma.user.create({ data: { email: `test-cp-${key}-${stamp}@example.test`, name: `[TEST] cp ${key}`, passwordHash: "", role } })).id;
    }
  });

  afterAll(async () => {
    if (projectId) await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.client.deleteMany({ where: { id: { in: clients } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: Object.values(users) } } });
    await prisma.user.deleteMany({ where: { id: { in: Object.values(users) } } });
  });

  it("lets a PM and an Admin add clients and keep contacts and notes, but not Management", async () => {
    const { createClientAction, saveContactAction, saveClientNotesAction, updateClientAction, mergeClientsAction, deleteClientAction } = await actions();
    currentSessionUserId = users.mgmt;
    expect(await createClientAction({ name: `[TEST] Refused ${stamp}`, industry: "" })).toEqual({
      ok: false,
      message: "Only a PM, an Admin or a Super Admin can add clients or change their contacts and notes.",
    });
    expect(await prisma.client.count({ where: { name: `[TEST] Refused ${stamp}` } })).toBe(0);

    currentSessionUserId = users.pm;
    const made = (await createClientAction({ name: `[TEST] Pm made ${stamp}`, industry: "" })) as { ok: true; id: string };
    expect(made.ok).toBe(true);
    clients.push(made.id);
    expect(await saveContactAction(made.id, null, { name: "Sample Contact", role: "", email: "", phone: "" })).toEqual({ ok: true });
    currentSessionUserId = users.tpm;
    expect(await saveClientNotesAction(made.id, "Met at the expo.")).toEqual({ ok: true });
    expect(await prisma.client.findUniqueOrThrow({ where: { id: made.id } })).toMatchObject({ notes: "Met at the expo." });

    const onlySuperAdmin = { ok: false, message: "Only a Super Admin can rename, merge or delete clients." };
    for (const who of ["tpm", "pm"] as const) {
      currentSessionUserId = users[who];
      expect(await updateClientAction(made.id, { name: `[TEST] Renamed ${stamp}` })).toEqual(onlySuperAdmin);
      expect(await mergeClientsAction(made.id, [made.id])).toEqual(onlySuperAdmin);
      expect(await deleteClientAction(made.id)).toEqual(onlySuperAdmin);
    }
  });

  it("asks before adding a name that looks like an existing client", async () => {
    currentSessionUserId = users.pm;
    const { createClientAction } = await actions();
    const base = (await createClientAction({ name: `Zqx Ceramics ${stamp}`, industry: "" })) as { ok: true; id: string };
    clients.push(base.id);
    expect(await createClientAction({ name: `Zqx Ceramic ${stamp}`, industry: "" })).toEqual({
      ok: false,
      message: `This looks like "Zqx Ceramics ${stamp}". Use that client, or tick "It's a different company" to add it anyway.`,
    });
    const anyway = (await createClientAction({ name: `Zqx Ceramic ${stamp}`, industry: "", differentCompany: true })) as { ok: true; id: string };
    expect(anyway.ok).toBe(true);
    clients.push(anyway.id);
  });

  it("adds a client, then saves its contacts, notes and details", async () => {
    currentSessionUserId = users.admin;
    const { createClientAction, saveContactAction, removeContactAction, updateClientAction, saveClientNotesAction } = await actions();
    const made = await createClientAction({ name: `[TEST] Page edits ${stamp}`, industry: "Retail" });
    expect(made.ok).toBe(true);
    const id = (made as { id: string }).id;
    clients.push(id);

    expect(await saveContactAction(id, null, { name: "Sample Contact", role: "Product owner", email: "sample.contact@example.test", phone: "" })).toEqual({ ok: true });
    const contact = await prisma.clientContact.findFirstOrThrow({ where: { clientId: id } });
    expect(contact).toMatchObject({ name: "Sample Contact", role: "Product owner" });
    expect(await saveContactAction(id, contact.id, { name: "Sample Contact", role: "Sponsor", email: "", phone: "" })).toEqual({ ok: true });
    expect((await prisma.clientContact.findUniqueOrThrow({ where: { id: contact.id } })).role).toBe("Sponsor");

    expect(await saveClientNotesAction(id, "Prefers a weekly call.")).toEqual({ ok: true });
    expect(await updateClientAction(id, { name: `[TEST] Page edits renamed ${stamp}`, industry: "Retail & online" })).toEqual({ ok: true });
    expect(await prisma.client.findUniqueOrThrow({ where: { id } })).toMatchObject({ name: `[TEST] Page edits renamed ${stamp}`, industry: "Retail & online", notes: "Prefers a weekly call." });

    expect(await removeContactAction(id, contact.id)).toEqual({ ok: true });
    expect(await prisma.clientContact.count({ where: { clientId: id } })).toBe(0);
  });

  it("won't delete a client with a project, and a merge moves the project", async () => {
    currentSessionUserId = users.admin;
    const { createClientAction, deleteClientAction, mergeClientsAction } = await actions();
    const keep = (await createClientAction({ name: `[TEST] Keep ${stamp}`, industry: "" })) as { ok: true; id: string };
    const dupe = (await createClientAction({ name: `[TEST] Keep Ltd ${stamp}`, industry: "", differentCompany: true })) as { ok: true; id: string };
    clients.push(keep.id, dupe.id);
    projectId = (await prisma.project.create({ data: { name: `[TEST] Client page project ${stamp}`, client: `[TEST] Keep Ltd ${stamp}`, clientId: dupe.id } })).id;

    expect(await deleteClientAction(dupe.id)).toEqual({ ok: false, message: "This client still has projects or deals. Merge it into another client instead." });
    expect(await mergeClientsAction(keep.id, [dupe.id])).toEqual({ ok: true, projects: 1, deals: 0 });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: projectId } })).toMatchObject({ clientId: keep.id, client: `[TEST] Keep ${stamp}` });
    expect(await prisma.client.count({ where: { id: dupe.id } })).toBe(0);
  });
});
