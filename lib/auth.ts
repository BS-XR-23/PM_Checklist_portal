import type { NextAuthOptions } from "next-auth";
import type { Provider } from "next-auth/providers/index";
import CredentialsProvider from "next-auth/providers/credentials";
import AzureADProvider from "next-auth/providers/azure-ad";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { startLoginAttempt } from "@/lib/login-limit";
import { profileEmail } from "@/lib/integrations/microsoft-auth-core";

/**
 * Microsoft sign-in for BS23 staff (Phase 4), on when IT has set the app
 * registration (AZURE_AD_TENANT_ID / _CLIENT_ID / _CLIENT_SECRET). The
 * redirect URI to register is <NEXTAUTH_URL>/api/auth/callback/azure-ad.
 */
export function microsoftSignInEnabled(): boolean {
  return !!(process.env.AZURE_AD_TENANT_ID && process.env.AZURE_AD_CLIENT_ID && process.env.AZURE_AD_CLIENT_SECRET);
}

function microsoftProvider(): Provider[] {
  if (!microsoftSignInEnabled()) return [];
  return [
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!,
      // The stock profile() also downloads the photo into the session
      // cookie; the portal doesn't show it, so keep the cookie small.
      profile(claims) {
        const c = claims as Record<string, unknown>;
        return { id: String(c.oid ?? c.sub), name: typeof c.name === "string" ? c.name : null, email: profileEmail(c), image: null };
      },
    }),
  ];
}

export const authOptions: NextAuthOptions = {
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials, req) {
        if (!credentials?.email || !credentials.password) return null;

        // Throws while sign-in is paused after too many wrong passwords.
        const attempt = await startLoginAttempt(credentials.email, req?.headers?.["x-forwarded-for"]);

        const user = await prisma.user.findUnique({ where: { email: credentials.email.toLowerCase() } });
        const valid = !!user && (await bcrypt.compare(credentials.password, user.passwordHash));
        // Deactivated accounts can't start a new session — surfaces as the
        // same generic invalid-credentials error, no info leak about why.
        if (!valid || !user.isActive) {
          await attempt.failed(user);
          return null;
        }

        await attempt.succeeded();
        return { id: user.id, email: user.email, name: user.name, role: user.role };
      },
    }),
    ...microsoftProvider(),
  ],
  callbacks: {
    // A Microsoft sign-in links to (or creates) the portal account with the
    // same email; refused accounts land back on the login page with
    // ?error=AccessDenied.
    async signIn({ account, profile }) {
      if (account?.provider !== "azure-ad") return true;
      const claims = (profile ?? {}) as Record<string, unknown>;
      // Loaded here, not at the top: it imports lib/rbac, which imports this file.
      const { linkMicrosoftAccount } = await import("@/lib/integrations/microsoft-auth");
      const linked = await linkMicrosoftAccount({
        oid: typeof claims.oid === "string" ? claims.oid : null,
        tid: typeof claims.tid === "string" ? claims.tid : null,
        email: profileEmail(claims),
        name: typeof claims.name === "string" ? claims.name : null,
      });
      return !!linked;
    },
    // `role` on the token/session is for fast, non-authoritative UI decisions
    // only (e.g. which nav tabs to render). Every real authorization check
    // (lib/rbac.ts) re-fetches the User row fresh from the DB instead of
    // trusting this — so a role change or access revocation takes effect
    // immediately, not "next login."
    async jwt({ token, user, account }) {
      if (account?.provider === "azure-ad") {
        // `user` here is the Microsoft profile; the session must carry the
        // portal account's id (signIn above has linked or created it).
        const email = (user?.email ?? token.email ?? "").toLowerCase();
        const portalUser = email ? await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, role: true } }) : null;
        if (!portalUser) throw new Error("No portal account for this Microsoft sign-in.");
        token.id = portalUser.id;
        token.role = portalUser.role;
        token.name = portalUser.name;
        token.email = email;
        return token;
      }
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string }).id = token.id as string;
        (session.user as { role?: string }).role = token.role as string;
      }
      return session;
    },
  },
};
