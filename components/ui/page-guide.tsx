import { PageGuidePanel } from "@/components/ui/page-guide-panel";

/**
 * Collapsible "why this page / how to fill it in" panel, one bullet per point.
 *
 * The list is built here, on the server, so each point gets its key from its
 * place in the list. Pages write `points` as an array of fragments without
 * keys; sent to a client component as they are, React warned "Each child in
 * a list should have a unique key" on every page with a guide. Only the
 * open/closed toggle runs in the browser (PageGuidePanel).
 */
export function PageGuide({ id, title, points }: { id: string; title: string; points: React.ReactNode[] }) {
  return (
    <PageGuidePanel id={id} title={title}>
      <ul className="px-4 pb-3.5 pt-0.5 space-y-1.5 text-sm text-brand-900/80 list-disc list-inside">
        {points.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </PageGuidePanel>
  );
}
