"use client";

import { useEffect } from "react";
import "./globals.css";
import { reportClientError } from "@/lib/report-client-error";

// Shown only when the root layout itself fails (app/error.tsx can't catch
// that, as it renders inside the layout). Replaces the whole page, so it has
// its own <html> and <body>. Used in production builds only.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    reportClientError(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="antialiased bg-slate-50 text-slate-900">
        <div className="min-h-screen flex items-center justify-center px-4">
          <div className="w-full max-w-sm text-center">
            <h1 className="text-xl font-semibold text-slate-900">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-500">
              The portal couldn&apos;t start this page. Try again — if it keeps happening, send your Super Admin this reference:
              {error.digest && <code className="block mt-2 text-xs text-slate-400">{error.digest}</code>}
            </p>
            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={reset}
                className="rounded-xl bg-brand-600 text-white text-sm font-medium px-4 py-2 hover:bg-brand-700"
              >
                Try again
              </button>
              {/* A full page load, since the app around this page failed. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/projects" className="rounded-md border border-slate-300 text-slate-700 text-sm font-medium px-4 py-2 hover:bg-slate-50">
                Back to Projects
              </a>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
