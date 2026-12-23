// Microsoft sign-in (Phase 4): who may sign in with a Microsoft account and
// what happens on their first sign-in. Pure (no DB) — tested in
// microsoft-auth-core.test.ts; lib/integrations/microsoft-auth.ts applies it.

import type { PortalLevel } from "@prisma/client";
import { legacyRoleFor, levelFromText } from "@/lib/user-rules";

export type MicrosoftProfile = { oid: string | null; tid: string | null; email: string | null; name: string | null };

export type ExistingAccount = { id: string; isActive: boolean; microsoftOid: string | null; role: string };

export type SignInDecision =
  | { action: "refuse"; reason: string }
  | { action: "link"; userId: string; setOid: boolean }
  | { action: "create"; email: string; name: string; level: PortalLevel; presalesAccess: boolean; role: "LIMITED" | "TEAM_MEMBER" | "PM" };

/** The email to match on: the token's email claim, else the sign-in name (UPN). */
export function profileEmail(claims: Record<string, unknown>): string | null {
  for (const k of ["email", "preferred_username", "upn"]) {
    const v = claims[k];
    if (typeof v === "string" && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim())) return v.trim().toLowerCase();
  }
  return null;
}

export function allowedDomains(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}

/**
 * Staff (BS23 Microsoft accounts) sign in with Microsoft; an existing portal
 * account with the same email is linked, otherwise one is created with the
 * default level (no projects until an Admin adds them): MICROSOFT_DEFAULT_ROLE
 * names a level or an old role, and only Project user or Guest is ever given
 * this way. Clients keep email and password.
 */
export function decideMicrosoftSignIn(
  profile: MicrosoftProfile,
  existing: ExistingAccount | null,
  settings: { tenantId: string; domains: string[]; defaultRole: string | undefined }
): SignInDecision {
  if (!profile.email) return { action: "refuse", reason: "The Microsoft account has no email address." };
  if (profile.tid && settings.tenantId && profile.tid.toLowerCase() !== settings.tenantId.toLowerCase()) {
    return { action: "refuse", reason: "That Microsoft account belongs to another organisation." };
  }
  const domain = profile.email.split("@")[1] ?? "";
  if (settings.domains.length && !settings.domains.includes(domain)) return { action: "refuse", reason: `Only ${settings.domains.join(", ")} accounts can sign in with Microsoft.` };

  if (existing) {
    if (!existing.isActive) return { action: "refuse", reason: "This portal account is deactivated." };
    if (existing.role === "CLIENT") return { action: "refuse", reason: "Client accounts sign in with email and password." };
    if (existing.microsoftOid && profile.oid && existing.microsoftOid !== profile.oid) {
      return { action: "refuse", reason: "This portal account is linked to a different Microsoft account." };
    }
    return { action: "link", userId: existing.id, setOid: !existing.microsoftOid && !!profile.oid };
  }
  const wanted = settings.defaultRole ? levelFromText(settings.defaultRole) : null;
  const { level, presalesAccess } = wanted?.level === "PROJECT_USER" ? wanted : { level: "GUEST" as const, presalesAccess: false };
  const role = legacyRoleFor(level, presalesAccess, null) as "LIMITED" | "TEAM_MEMBER" | "PM";
  return { action: "create", email: profile.email, name: profile.name?.trim() || profile.email.split("@")[0], level, presalesAccess, role };
}

/** Starts the stored value of an account made by a Microsoft sign-in: not a hash, so no password ever matches it. */
export const MICROSOFT_ONLY_HASH_PREFIX = "!microsoft-only!";
