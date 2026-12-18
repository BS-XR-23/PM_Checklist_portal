// Error tracking in the browser. The Sentry build plugin adds this file to
// the pages only when NEXT_PUBLIC_SENTRY_DSN is set at build time
// (next.config.mjs). Catches uncaught errors and unhandled promise rejections.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/error-tracking-core";

Sentry.init(sentryOptions());
