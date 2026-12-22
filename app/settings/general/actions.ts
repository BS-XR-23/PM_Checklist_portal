"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser, writeAudit } from "@/lib/rbac";
import { USD_TO_BDT_RATE_KEY, getUsdToBdtRate, parseUsdToBdtRate } from "@/lib/app-settings";
import { UserError } from "@/lib/user-error";
import { can } from "@/lib/access-core";

export async function saveUsdToBdtRate(input: string): Promise<{ ok: boolean; message: string }> {
  const user = await requireUser();
  if (!can(user, "settings.manage")) throw new UserError("Only a Super Admin can change portal settings.");

  const parsed = parseUsdToBdtRate(input);
  if (!parsed.ok) return { ok: false, message: parsed.error };

  const before = await getUsdToBdtRate();
  if (parsed.rate === before) return { ok: true, message: `The rate is already ${before}.` };

  await prisma.appSetting.upsert({
    where: { key: USD_TO_BDT_RATE_KEY },
    create: { key: USD_TO_BDT_RATE_KEY, value: parsed.rate, updatedById: user.id },
    update: { value: parsed.rate, updatedById: user.id },
  });
  await writeAudit({
    actor: user,
    action: "update",
    entityType: "AppSetting",
    entityId: USD_TO_BDT_RATE_KEY,
    summary: `Changed the USD to BDT rate from ${before} to ${parsed.rate}`,
    diff: { before, after: parsed.rate },
  });

  revalidatePath("/settings/general");
  revalidatePath("/presales", "layout");
  return { ok: true, message: `Saved: 1 USD = ${parsed.rate} BDT.` };
}
