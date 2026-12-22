import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * The Portfolio's old Presales tab, a copy of the presales dashboard: its place
 * is now the Summary tab. Old links and bookmarks go to the dashboard itself,
 * which checks who may see it.
 */
export default async function PortfolioPresalesPage(props: { searchParams: Promise<{ period?: string }> }) {
  const { period } = await props.searchParams;
  redirect(period ? `/presales/dashboard?period=${encodeURIComponent(period)}` : "/presales/dashboard");
}
