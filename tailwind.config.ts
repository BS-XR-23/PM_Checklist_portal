import type { Config } from "tailwindcss";
import colors from "tailwindcss/colors";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        // Semantic colors: one color, one meaning, on every page.
        // Use these in place of the raw palette names so a color always
        // says the same thing:
        //   brand: actions and selection (buttons, links, the open menu item, the chosen filter)
        //   good:  done or healthy (collected, paid, Active)
        //   warn:  waiting on something (invoiced and due, pending, Prospect, presales pipeline)
        //   risk:  needs action now (overdue, at risk, failed)
        // Neutral (inactive, no work, remaining to bill, empty) stays slate.
        // Each is the full 50–950 scale, e.g. bg-good-50 text-good-700.
        brand: colors.blue,
        good: colors.emerald,
        warn: colors.amber,
        risk: colors.red,
      },
    },
  },
  plugins: [],
};
export default config;
