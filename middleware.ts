export { default } from "next-auth/middleware";

// api/jobs (background job tick) and api/calendar (private .ics feed) are
// called by machines without a session; each checks its own secret.
export const config = {
  matcher: ["/((?!api/auth|api/jobs|api/calendar|login|_next/static|_next/image|favicon.ico).*)"],
};
