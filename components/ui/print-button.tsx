"use client";

import { IconFileText } from "@/components/layout/icons";

/** Opens the browser's print dialog (print or save as PDF). Hidden on paper. `className` replaces the default look. */
export function PrintButton({ label = "Print", className }: { label?: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className={`${className ?? "inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"} print:hidden`}
    >
      <IconFileText className="h-4 w-4" />
      {label}
    </button>
  );
}
