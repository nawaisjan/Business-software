import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

/**
 * Design tokens for the whole app — every screen (desktop + web) imports this one config.
 * Rule from the project brief (§5): ONE accent color for every primary action, everywhere.
 * `danger`/`success` are semantic status colors only (e.g. "they owe you" vs "you owe them")
 * — never used for a primary call-to-action button.
 */
const config: Config = {
  content: [],
  theme: {
    extend: {
      colors: {
        accent: {
          50: "#eff6ff",
          100: "#dbeafe",
          200: "#bfdbfe",
          300: "#93c5fd",
          400: "#60a5fa",
          500: "#2563eb",
          600: "#1d4ed8",
          700: "#1e40af",
          800: "#1e3a8a",
          900: "#172554",
        },
        success: {
          50: "#f0fdf4",
          500: "#16a34a",
          600: "#15803d",
        },
        danger: {
          50: "#fef2f2",
          500: "#dc2626",
          600: "#b91c1c",
        },
        neutral: {
          50: "#f8fafc",
          100: "#f1f5f9",
          200: "#e2e8f0",
          300: "#cbd5e1",
          400: "#94a3b8",
          500: "#64748b",
          600: "#475569",
          700: "#334155",
          800: "#1e293b",
          900: "#0f172a",
        },
        // The one deliberate exception to "everything is neutral/white" — a dark
        // navy sidebar for visual polish, styled to match a specific reference
        // (client-approved) rather than reusing `accent` for its active state.
        sidebar: {
          DEFAULT: "#1a1c3b",
          hover: "#262848",
          active: "#34366b",
          border: "#30325a",
          muted: "#a5a6c9",
        },
      },
      fontFamily: {
        sans: ["Inter", "Noto Nastaliq Urdu", "system-ui", "sans-serif"],
      },
      fontSize: {
        // Deliberately few sizes — the brief calls for one consistent type scale, not eight.
        caption: ["0.8125rem", { lineHeight: "1.25rem" }],
        body: ["0.9375rem", { lineHeight: "1.5rem" }],
        headline: ["1.5rem", { lineHeight: "2rem", fontWeight: "600" }],
        display: ["2rem", { lineHeight: "2.5rem", fontWeight: "700" }],
      },
      borderRadius: {
        DEFAULT: "0.5rem",
        lg: "0.75rem",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
