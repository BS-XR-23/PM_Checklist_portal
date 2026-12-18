// pm2 settings for the jobs worker (README, "Background jobs"). `npm run
// build` on the server runs `pm2 startOrRestart` with this file
// (scripts/build.mjs), so the worker starts on the first update and gets the
// new code on every later one.
const path = require("node:path");

module.exports = {
  apps: [
    {
      name: "portal-jobs",
      script: "dist/jobs-worker.cjs",
      cwd: path.resolve(__dirname, ".."),
      // A stop or restart lets the running job finish (lib/jobs/worker.ts).
      kill_timeout: 10 * 60_000,
      time: true,
    },
  ],
};
