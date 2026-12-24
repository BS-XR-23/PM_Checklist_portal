import { TONE, type Swatch } from "@/lib/colors";

// NONE = "No data yet": nothing to judge health on — no started sprint, no
// client milestone, no risk logged. Shown grey instead of GREEN so a project
// that hasn't been set up yet doesn't read as "Healthy".
export type Rag = "RED" | "AMBER" | "GREEN" | "NONE";

// From the shared semantic tones (lib/colors.ts): Critical is solid red,
// At Risk amber, Healthy green, No data grey.
// Use bg + text for a pill, solid for a dot or chart slice, ink for text on white.
export const RAG_COLORS: Record<Rag, Swatch> = {
  RED: { ...TONE.riskStrong, label: "Red" },
  AMBER: { ...TONE.warn, label: "Amber" },
  GREEN: { ...TONE.good, label: "Green" },
  NONE: { ...TONE.neutral, label: "No data" },
};

/** Plain-language health label — one wording for every list, card, and export. */
export const RAG_LABELS: Record<Rag, string> = {
  RED: "Critical",
  AMBER: "At Risk",
  GREEN: "Healthy",
  NONE: "No data yet",
};

// How a project's RAG is decided lives in lib/project-health.ts
// (computeProjectHealth) — the single definition every page uses.
