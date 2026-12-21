"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/** The row a global search result points at: ?item=<id> on a list page (lib/search.ts). */
export function useFocusedItemId(): string | null {
  return useSearchParams().get("item");
}

/** Shown on that row for as long as the link is open. */
export const FOCUSED_ITEM_CLASS = "bg-amber-50 shadow-[inset_3px_0_0_#F59E0B]";

/**
 * For a list row: scrolls it into view when it's the one asked for. The list
 * makes sure the row is there first (unfolds closed items, clears filters).
 */
export function useFocusedRow<T extends HTMLElement>(id: string) {
  const ref = useRef<T>(null);
  const focused = useFocusedItemId() === id;
  useEffect(() => {
    if (focused) ref.current?.scrollIntoView({ block: "center" });
  }, [focused]);
  return { ref, focused };
}
