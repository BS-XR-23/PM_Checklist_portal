import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The old Admin → Clients list: adding and merging clients are now on the Clients list. */
export default async function AdminClientsPage(props: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await props.searchParams;
  redirect(q ? `/clients?q=${encodeURIComponent(q)}` : "/clients");
}
