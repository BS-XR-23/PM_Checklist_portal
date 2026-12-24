"use client";

import { useEffect, useState, Suspense } from "react";
import { getProviders, signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { loginErrorText } from "@/lib/login-message";
import { AUTH_CARD, AUTH_INPUT, AUTH_LABEL, AUTH_SUBMIT, AuthShell } from "@/components/ui/auth-shell";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = searchParams.get("callbackUrl") || "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Microsoft sign-in shows only when IT has set up the app (lib/auth.ts).
  const [microsoft, setMicrosoft] = useState(false);
  const oauthError = searchParams.get("error");

  useEffect(() => {
    getProviders()
      .then((p) => setMicrosoft(!!p?.["azure-ad"]))
      .catch(() => setMicrosoft(false));
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });

    setSubmitting(false);

    if (res?.error) {
      setError(loginErrorText(res.error));
      return;
    }
    router.push(callbackUrl);
    router.refresh();
  }

  return (
    <AuthShell title="XR PM Checklist Portal" subtitle="Fixed-budget XR project governance for BS23 PMs.">
      {oauthError && oauthError !== "CredentialsSignin" && (
        <p role="alert" className="mb-4 rounded-xl border border-risk-200 bg-risk-50 px-3 py-2 text-sm text-risk-700">
          {oauthError === "AccessDenied"
            ? "That Microsoft account can't sign in here. Staff accounts are linked by email; if yours is deactivated or a client account, ask your Super Admin."
            : "Microsoft sign-in didn't finish. Try again, or use your email and password."}
        </p>
      )}

      {microsoft && (
        <div className="mb-4">
          <button
            type="button"
            onClick={() => signIn("azure-ad", { callbackUrl })}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white bg-white/90 py-2.5 text-sm font-semibold text-slate-800 shadow-[0_4px_12px_rgba(15,23,42,0.08)] backdrop-blur hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
          >
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 21 21">
              <rect x="1" y="1" width="9" height="9" fill="#f25022" />
              <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
              <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
              <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
            </svg>
            Sign in with Microsoft
          </button>
          <p className="mt-2 text-center text-xs text-slate-600">BS23 staff. Clients and guests use email and password below.</p>
        </div>
      )}

      <form onSubmit={onSubmit} className={AUTH_CARD}>
        <div>
          <label htmlFor="email" className={AUTH_LABEL}>
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={AUTH_INPUT}
          />
        </div>
        <div>
          <label htmlFor="password" className={AUTH_LABEL}>
            Password
          </label>
          <input
            id="password"
            type="password"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={AUTH_INPUT}
          />
        </div>

        {error && <p role="alert" className="text-sm text-risk-600">{error}</p>}

        <button
          type="submit"
          disabled={submitting}
          className={AUTH_SUBMIT}
        >
          {submitting ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <p className="mt-4 text-center text-xs text-slate-500">
        No account? Ask your Super Admin to create one for you.
      </p>
    </AuthShell>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
