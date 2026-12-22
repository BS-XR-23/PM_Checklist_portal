import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** The old Admin page for one client: editing, contacts and merging are now on the client's page. */
export default async function AdminClientPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  redirect(`/clients/${encodeURIComponent(id)}`);
}
