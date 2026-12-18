#!/usr/bin/env node
// Bundles the jobs worker (scripts/jobs-worker.ts) into dist/jobs-worker.cjs.
// Run by `npm run build` after `next build` (scripts/build.mjs), so a deploy
// updates the worker with the web app; restart both.
//
// The app's own code is bundled; packages stay in node_modules. Two Next.js
// pieces don't work outside the Next server and are replaced:
//   - `server-only` (it throws outside Next's server bundle) by nothing;
//   - `next/cache` by a revalidatePath that does nothing. Every portal page
//     is rendered per request, so there's no cache for a job to refresh.
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { buildValues } from "./build-values.mjs";

const stubs = {
  "server-only": "",
  "next/cache": "export function revalidatePath() {}\nexport function revalidateTag() {}\n",
};

export async function buildWorker({ outfile = "dist/jobs-worker.cjs" } = {}) {
  const define = Object.fromEntries(Object.entries(buildValues()).map(([k, v]) => [`process.env.${k}`, JSON.stringify(v)]));
  await build({
    entryPoints: ["scripts/jobs-worker.ts"],
    outfile,
    bundle: true,
    platform: "node",
    target: "node18",
    format: "cjs",
    packages: "external",
    tsconfig: "tsconfig.json",
    define,
    logLevel: "warning",
    plugins: [
      {
        name: "next-server-stubs",
        setup(b) {
          b.onResolve({ filter: /^(server-only|next\/cache)$/ }, (args) => ({ path: args.path, namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path], loader: "js" }));
        },
      },
    ],
  });
  return outfile;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = await buildWorker();
  console.log(`> Built the jobs worker: ${out}`);
}
