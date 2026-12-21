import withAuth from "next-auth/middleware";

// Runs before every page and action below: no session, no page (Next.js 16's
// name for middleware). Written out because Next doesn't see a re-export.
export default withAuth;

// api/jobs (background job tick), api/calendar (private .ics feed) and
// api/hooks (Jira webhooks, release pipeline) are called by machines without
// a session; each checks its own secret or token. api/health is for an uptime
// monitor and returns only whether the portal is up. retro/
// is the team's retro page, opened from the PM's private link (the token
// in the URL is the credential; app/retro/[token]).
export const config = {
  matcher: ["/((?!api/auth|api/jobs|api/calendar|api/hooks/|api/health|retro/|login|_next/static|_next/image|favicon.ico).*)"],
};
