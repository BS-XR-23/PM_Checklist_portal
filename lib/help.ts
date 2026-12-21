import "server-only";
import guide from "@/docs/USER_GUIDE.md";
import { guideHeadings, renderGuide, renderTopic } from "@/lib/help-guide";
import type { HelpTopic } from "@/lib/help-core";

// The guide is part of the build (next.config.mjs), so it only changes with a
// new version: each piece is worked out once.
let full: { headings: ReturnType<typeof guideHeadings>; html: string } | null = null;
const topics = new Map<string, HelpTopic>();

export function helpGuide() {
  return (full ??= { headings: guideHeadings(guide), html: renderGuide(guide) });
}

export function helpTopic(slug: string): HelpTopic | null {
  const known = topics.get(slug);
  if (known) return known;
  const topic = renderTopic(guide, slug);
  if (topic) topics.set(slug, topic);
  return topic;
}
