import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getPasswordChangeUser } from "@/lib/rbac";
import { AuthShell } from "@/components/ui/auth-shell";
import { ChangePasswordForm } from "./change-password-form";

export const metadata = { title: "Choose a new password" };

/** Where every page sends someone whose password was reset, until they choose a new one (lib/rbac.ts). */
export default async function ChangePasswordPage() {
  const user = await getPasswordChangeUser();
  if (!user) redirect((await getServerSession(authOptions)) ? "/" : "/login");

  return (
    <AuthShell
      title="Choose a new password"
      subtitle={<>Your password was reset. Choose your own for <span className="font-semibold text-slate-800 break-words">{user.email}</span> before you go on; the one you were given stops working.</>}
    >
      <ChangePasswordForm />
    </AuthShell>
  );
}
