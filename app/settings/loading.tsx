import { PageSkeleton } from "@/components/ui/page-skeleton";

/** Shown while a page in this section loads, inside the section's layout (its header and tabs stay put). */
export default function Loading() {
  return <PageSkeleton />;
}
