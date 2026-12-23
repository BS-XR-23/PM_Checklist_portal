import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getPasswordChangeUser } from "@/lib/rbac";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = { title: "Choose a new password" };

/** Where every page sends someone whose password was reset, until they choose a new one (lib/rbac.ts). */
export default async function ChangePasswordPage() {
  const user = await getPasswordChangeUser();
  if (!user) redirect((await getServerSession(authOptions)) ? "/" : "/login");

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-semibold text-slate-900">Choose a new password</h1>
          <p className="mt-1 text-sm text-slate-500">
            Your password was reset. Choose your own for {user.email} before you go on; the one you were given stops working.
          </p>
        </div>
        <ChangePasswordForm />
      </div>
    </div>
  );
}
