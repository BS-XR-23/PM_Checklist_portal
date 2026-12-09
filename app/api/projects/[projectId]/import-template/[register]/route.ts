import { NextResponse } from "next/server";
import { getModuleAccess, meetsLevel } from "@/lib/rbac";
import { REGISTERS, isRegisterKey, templateWorkbook } from "@/lib/register-import";

export const dynamic = "force-dynamic";

/** The import template (.xlsx) for one register: headings, an example row, the allowed values. */
export async function GET(_req: Request, { params }: { params: { projectId: string; register: string } }) {
  if (!isRegisterKey(params.register)) return new NextResponse("Not found", { status: 404 });
  const spec = REGISTERS[params.register];
  if (!meetsLevel(await getModuleAccess(params.projectId, spec.module), "WRITE")) return new NextResponse("Not found", { status: 404 });
  const body = templateWorkbook(params.register);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${spec.key}-import-template.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}
