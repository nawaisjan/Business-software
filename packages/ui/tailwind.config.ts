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
          50: "#fdf1ef",
          100: "#fce1dc",
          200: "#f9c4ba",
          300: "#f49c89",
          400: "#ee6f52",
          500: "#e9542f",
          600: "#e74425",
          700: "#c13820",
          800: "#9c2e1b",
          900: "#7d2617",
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
        // The sidebar is the same brand red as the primary accent (client-approved
        // reference) — hover/active are just darker steps of it, not a second color.
        sidebar: {
          DEFAULT: "#e74425",
          hover: "#d33c1f",
          active: "#bf351b",
          border: "#c93a1e",
          muted: "#f8cdc0",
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
