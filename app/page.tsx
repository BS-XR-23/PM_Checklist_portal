import { redirect } from "next/navigation";
import { requireUser } from "@/lib/rbac";
import { hasMyWork } from "@/lib/my-work";

/** Where signing in lands: My Work for those who have it, the projects list for everyone else. */
export default async function Home() {
  const user = await requireUser();
  redirect(hasMyWork(user.role) ? "/my-work" : "/projects");
}
