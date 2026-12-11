"use client";

import { formatDateTime } from "@/lib/format";

/**
 * A date and time in the viewer's own timezone. Server-rendered times use the
 * server's timezone, which is wrong for short deadlines (a retro link open for
 * a few hours), so this formats again in the browser.
 */
export function LocalDateTime({ value }: { value: string }) {
  return (
    <time dateTime={value} suppressHydrationWarning>
      {formatDateTime(value)}
    </time>
  );
}
