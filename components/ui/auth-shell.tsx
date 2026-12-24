import { DecorBackground } from "@/components/ui/decor-background";

/**
 * The frame of the pages someone sees before the portal itself: sign-in and
 * choosing a new password. The dashboards' pale canvas and decorative
 * background, the XR mark, a title and a line under it, then a narrow column
 * for the form (put it on AUTH_CARD).
 */
export function AuthShell({ title, subtitle, children }: { title: React.ReactNode; subtitle?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#F3F6FB] px-4 py-10">
      <DecorBackground />
      <div className="relative w-full max-w-sm">
        <div className="mb-7 flex flex-col items-center text-center">
          <span
            aria-hidden
            className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-600 to-sky-400 text-base font-extrabold tracking-tight text-white shadow-[0_12px_28px_rgba(37,99,235,0.35)]"
          >
            XR
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-slate-600">{subtitle}</p>}
        </div>
        {children}
      </div>
    </div>
  );
}

/** The frosted card a sign-in or password form sits on. */
export const AUTH_CARD = "space-y-4 rounded-2xl border border-white bg-white/85 p-6 shadow-[0_10px_30px_rgba(15,23,42,0.08)] backdrop-blur";

/** A text field on those forms: white, with a brand-blue focus ring. */
export const AUTH_INPUT =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200";

/** Their main button: solid brand blue. */
export const AUTH_SUBMIT =
  "w-full rounded-xl bg-brand-600 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(37,99,235,0.28)] hover:bg-brand-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 focus-visible:ring-offset-2 disabled:opacity-60";

export const AUTH_LABEL = "mb-1 block text-sm font-medium text-slate-700";
