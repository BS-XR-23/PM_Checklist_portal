// Next.js runs this in the browser before the app starts. Error tracking is the
// only thing here. `require`, not `import`: it runs at once, so early errors are
// caught, and a build without a DSN leaves the whole SDK out.
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require("./lib/error-tracking-client");
}
