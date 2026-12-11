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
        // Full 50–900 scales: screens reference steps like success-700 / danger-300, and a
        // missing step silently generates no CSS. 500/600 are unchanged from the original.
        success: {
          50: "#f0fdf4",
          100: "#dcfce7",
          200: "#bbf7d0",
          300: "#86efac",
          400: "#4ade80",
          500: "#16a34a",
          600: "#15803d",
          700: "#166534",
          800: "#14532d",
          900: "#052e16",
        },
        danger: {
          50: "#fef2f2",
          100: "#fee2e2",
          200: "#fecaca",
          300: "#fca5a5",
          400: "#f87171",
          500: "#dc2626",
          600: "#b91c1c",
          700: "#991b1b",
          800: "#7f1d1d",
          900: "#450a0a",
        },
        warning: {
          50: "#fffbeb",
          100: "#fef3c7",
          200: "#fde68a",
          300: "#fcd34d",
          400: "#fbbf24",
          500: "#d97706",
          600: "#b45309",
          700: "#92400e",
          800: "#78350f",
          900: "#451a03",
        },
        // Neutral information (tips, "estimated" notes, sync status) — never an action color.
        info: {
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
        sans: ["Inter Variable", "Inter", "Noto Naskh Arabic Variable", "system-ui", "sans-serif"],
      },
      fontSize: {
        // Deliberately few sizes — the brief calls for one consistent type scale, not eight.
        // Tiny labels only: sidebar captions and keyboard hints.
        micro: ["0.6875rem", { lineHeight: "1rem" }],
        caption: ["0.8125rem", { lineHeight: "1.25rem" }],
        body: ["0.9375rem", { lineHeight: "1.5rem" }],
        headline: ["1.5rem", { lineHeight: "2rem", fontWeight: "600" }],
        display: ["2rem", { lineHeight: "2.5rem", fontWeight: "700" }],
      },
      // Named elevations: cards sit on "card", floating menus on "popover", dialogs/toasts on "overlay".
      boxShadow: {
        card: "0 1px 2px 0 rgb(15 23 42 / 0.06), 0 0 0 1px rgb(15 23 42 / 0.04)",
        popover: "0 8px 24px -4px rgb(15 23 42 / 0.14), 0 0 0 1px rgb(15 23 42 / 0.06)",
        overlay: "0 24px 48px -12px rgb(15 23 42 / 0.28), 0 0 0 1px rgb(15 23 42 / 0.06)",
      },
      keyframes: {
        shimmer: { "100%": { transform: "translateX(100%)" } },
        // A row that just changed (e.g. a scanned item's line): a highlight that fades out.
        flash: { "0%": { opacity: "1" }, "100%": { opacity: "0" } },
      },
      animation: {
        shimmer: "shimmer 1.4s infinite",
        flash: "flash 0.9s ease-out forwards",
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
