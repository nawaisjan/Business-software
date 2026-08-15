import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import type { Language } from "@business-suite/types";

/**
 * import.meta.glob picks up every locale/{lang}/{namespace}.json file at build time —
 * adding a new namespace file later needs no edit here, which matters because these
 * files get filled in screen-by-screen as each one is migrated to translation keys.
 */
const modules = import.meta.glob("../locales/*/*.json", { eager: true }) as Record<
  string,
  { default: Record<string, unknown> }
>;

const resources: Record<string, Record<string, Record<string, unknown>>> = {};

for (const [path, mod] of Object.entries(modules)) {
  const match = path.match(/\.\.\/locales\/([^/]+)\/([^/]+)\.json$/);
  if (!match) continue;
  const [, lang, namespace] = match;
  resources[lang!] ??= {};
  resources[lang!]![namespace!] = mod.default;
}

/** ur and ps are RTL scripts; ur-roman is Urdu written in Latin script, so it stays LTR. */
export function isRtlLanguage(language: Language): boolean {
  return language === "ur" || language === "ps";
}

export function applyDocumentDirection(language: Language): void {
  document.documentElement.dir = isRtlLanguage(language) ? "rtl" : "ltr";
  document.documentElement.lang = language;
}

i18n.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  defaultNS: "common",
  interpolation: { escapeValue: false },
});

export default i18n;
