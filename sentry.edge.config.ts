// Error tracking in the edge runtime (middleware). Loaded by
// instrumentation.ts only when NEXT_PUBLIC_SENTRY_DSN is set.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions } from "@/lib/error-tracking-core";

Sentry.init(sentryOptions());
