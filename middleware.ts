export { default } from "next-auth/middleware";

// api/jobs (background job tick) and api/calendar (private .ics feed) are
// called by machines without a session; each checks its own secret. retro/
// is the team's retro page, opened from the PM's private link (the token
// in the URL is the credential; app/retro/[token]).
export const config = {
  matcher: ["/((?!api/auth|api/jobs|api/calendar|retro/|login|_next/static|_next/image|favicon.ico).*)"],
};
