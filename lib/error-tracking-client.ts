// Error tracking in the browser, loaded by instrumentation-client.ts only when
// NEXT_PUBLIC_SENTRY_DSN is set at build time. Catches uncaught errors and
// unhandled promise rejections.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/error-tracking-core";

Sentry.init(sentryOptions());
