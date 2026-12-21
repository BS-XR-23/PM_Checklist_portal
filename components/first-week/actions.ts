"use server";

import { cookies } from "next/headers";
import { requireProjectAccess } from "@/lib/rbac";
import { FIRST_WEEK_COOKIE } from "@/lib/first-week";
import { FIRST_WEEK_DAYS } from "@/lib/first-week-core";

// A personal choice, kept in this browser: hiding the steps for the Super
// Admin who created the project mustn't hide them from its PM.
export async function setFirstWeekHidden(projectId: string, hidden: boolean) {
  await requireProjectAccess(projectId);
  (await cookies()).set({
    name: FIRST_WEEK_COOKIE,
    value: hidden ? "1" : "",
    path: `/projects/${projectId}`,
    maxAge: hidden ? FIRST_WEEK_DAYS * 86_400 : 0,
    httpOnly: true,
    sameSite: "lax",
    secure: !!process.env.NEXTAUTH_URL?.startsWith("https"),
  });
}
