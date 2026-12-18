// Categorical slots from the dataviz skill's validated default palette
// (light mode only — this internal tool doesn't implement dark mode).
// Order is fixed; validated via scripts/validate_palette.js.
export const CHART_SERIES = {
  blue: "#2a78d6",
  orange: "#eb6834",
  aqua: "#1baf7a",
};

// A gray for "not set" stacked beside the series (the presales forecast). A
// context gray, so it fails the validator's chroma floor by design; it clears
// the separation floors next to aqua (CVD ΔE 9.2, normal vision 17.2). A
// lighter gray doesn't.
export const CHART_CONTEXT_GRAY = "#78766f";

export const CHART_CHROME = {
  surface: "#fcfcfb",
  textPrimary: "#0b0b0b",
  textSecondary: "#52514e",
  muted: "#898781",
  gridline: "#e1e0d9",
  baseline: "#c3c2b7",
};
