// Error tracking on the Node.js server. Loaded by instrumentation.ts only
// when NEXT_PUBLIC_SENTRY_DSN is set. See lib/error-tracking-core.ts.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/error-tracking-core";

Sentry.init({
  ...sentryOptions(),
  integrations: [
    // Everything the server logs with console.error becomes an event: Next.js
    // logs server errors that way, and so do the app's own handled failures.
    Sentry.captureConsoleIntegration({ levels: ["error"] }),
  ],
});
