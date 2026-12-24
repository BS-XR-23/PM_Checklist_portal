import { PageSkeleton } from "@/components/ui/page-skeleton";

/** Shown while this page loads; the page itself draws the sidebar (AppShell), so the skeleton does too. */
export default function Loading() {
  return <PageSkeleton shell />;
}
