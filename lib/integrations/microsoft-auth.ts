import { syncStaffingAccessForUser } from "@/lib/staffing-access";
import { LEVEL_LABELS } from "@/lib/constants";
import "server-only";
import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { writeAudit } from "@/lib/rbac";
import { getSystemActor } from "@/lib/system-actor";
import { notify } from "@/lib/notify";
import { MICROSOFT_ONLY_HASH_PREFIX, allowedDomains, decideMicrosoftSignIn, type MicrosoftProfile } from "@/lib/integrations/microsoft-auth-core";
import { usersWhoCan } from "@/lib/access-core";

// Applies a Microsoft sign-in (lib/auth.ts calls this from NextAuth's signIn
// callback). Returns the portal user, or null to refuse (NextAuth then shows
// "Access denied" on the login page).

export type LinkedUser = { id: string; email: string; name: string; role: string };

export async function linkMicrosoftAccount(profile: MicrosoftProfile): Promise<LinkedUser | null> {
  if (!profile.email) return null;
  const existing = await prisma.user.findUnique({ where: { email: profile.email }, select: { id: true, email: true, name: true, role: true, isActive: true, microsoftOid: true, mustChangePassword: true } });
  const decision = decideMicrosoftSignIn(profile, existing, {
    tenantId: process.env.AZURE_AD_TENANT_ID ?? "",
    domains: allowedDomains(process.env.MICROSOFT_ALLOWED_DOMAINS),
    defaultRole: process.env.MICROSOFT_DEFAULT_ROLE,
  });

  if (decision.action === "refuse") {
    console.warn(`[auth] Microsoft sign-in refused: ${decision.reason}`);
    return null;
  }

  if (decision.action === "link") {
    // Still holding the password a new account or a reset gave them (perhaps
    // the shared default): Microsoft has proved who they are, so that
    // password is switched off, Microsoft only, rather than asking them to
    // choose a portal password they don't need.
    const dropGiven = existing!.mustChangePassword;
    if (decision.setOid || dropGiven) {
      try {
        await prisma.user.update({
          where: { id: decision.userId },
          data: {
            ...(decision.setOid ? { microsoftOid: profile.oid } : {}),
            ...(dropGiven ? { passwordHash: `${MICROSOFT_ONLY_HASH_PREFIX}${randomBytes(16).toString("hex")}`, mustChangePassword: false } : {}),
          },
        });
      } catch (err) {
        // The same Microsoft account is already linked to another portal account.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null;
        throw err;
      }
    }
    if (dropGiven) {
      const actor = await getSystemActor();
      await writeAudit({ actor, action: "update", entityType: "User", entityId: existing!.id, summary: `${existing!.email} signed in with Microsoft: the password they were given no longer works` });
    }
    return { id: existing!.id, email: existing!.email, name: existing!.name, role: existing!.role };
  }

  // First sign-in: a new account, with no usable password (Microsoft only),
  // linked to the Person with the same email when there is one.
  let user;
  try {
    user = await prisma.user.create({
      data: {
        email: decision.email,
        name: decision.name,
        level: decision.level,
        presalesAccess: decision.presalesAccess,
        role: decision.role,
        microsoftOid: profile.oid,
        passwordHash: `${MICROSOFT_ONLY_HASH_PREFIX}${randomBytes(16).toString("hex")}`,
      },
      select: { id: true, email: true, name: true, role: true, level: true },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return null; // signed in twice at once, or oid already linked
    throw err;
  }
  const person = await prisma.person.findFirst({ where: { userId: null, email: { equals: decision.email, mode: "insensitive" } }, select: { id: true } });
  if (person) await prisma.person.update({ where: { id: person.id }, data: { userId: user.id } });
  else await prisma.person.create({ data: { name: decision.name, email: decision.email, userId: user.id } });
  // A Project user gets the projects their person is already staffed on.
  await syncStaffingAccessForUser(user.id);

  const actor = await getSystemActor();
  await writeAudit({ actor, action: "create", entityType: "User", entityId: user.id, summary: `Created ${user.name}'s account on their first Microsoft sign-in (${LEVEL_LABELS[user.level]})${person ? ", linked to their Person record" : ""}` });
  const admins = await prisma.user.findMany({ where: { ...usersWhoCan("users.manage"), isActive: true }, select: { id: true } });
  await notify({
    userIds: admins.map((a) => a.id),
    type: "NEW_ACCOUNT",
    title: `${user.name} signed in with Microsoft for the first time`,
    body: `Their account was created as ${LEVEL_LABELS[user.level]}. Give them a level and projects on Admin → Portal accounts.`,
    href: "/admin/users",
    dedupeKey: `new-account:${user.id}`,
  }).catch((err) => console.error("[auth] could not alert admins about a new account", err));
  return user;
}
