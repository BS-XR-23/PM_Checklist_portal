// Reports an error caught by an error boundary (app/error.tsx,
// app/global-error.tsx). An error with a digest happened on the server and
// was reported there with its real message; the browser only sees a
// placeholder, so it isn't sent again. Loads the SDK only when error
// tracking is on; without a DSN the build leaves the import out.
export function reportClientError(error: Error & { digest?: string }): void {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    if (error.digest) return;
    void import("@sentry/nextjs")
      .then((Sentry) => Sentry.captureException(error))
      .catch(() => undefined);
  }
}
