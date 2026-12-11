import { ApiHttpError } from "@business-suite/api";
import i18n from "./i18n";

/** Zod's generic messages say nothing useful to a shopkeeper; our schemas' own messages do. */
const GENERIC_VALIDATION = /^(Required|Invalid input|Expected .+, received .+|Invalid (enum value|type).*)$/i;

/**
 * A validation error from the main process arrives as Zod's JSON list of issues. Turn it
 * into one plain sentence: the schema's own messages (e.g. "Quantity must be greater than
 * 0") when it has them, otherwise a generic "check the form".
 */
function validationMessage(text: string): string | null {
  if (!text.startsWith("[")) return null;
  try {
    const issues = JSON.parse(text) as { message?: unknown }[];
    if (!Array.isArray(issues) || issues.length === 0) return null;
    const messages = [...new Set(issues.map((i) => (typeof i?.message === "string" ? i.message.trim() : "")))].filter(
      (m) => m && !GENERIC_VALIDATION.test(m),
    );
    return messages.length > 0 ? messages.join(". ") : i18n.t("common:feedback.validationError");
  } catch {
    return null;
  }
}

/**
 * Human-readable message from a failed `window.api` call. Electron wraps errors thrown
 * in the main process as "Error invoking remote method '<channel>': Error: <message>";
 * users should only ever see <message> (and never raw validation JSON).
 */
export function ipcErrorMessage(error: unknown, fallback = i18n.t("common:feedback.genericError")): string {
  // Web: the server couldn't be reached at all (said in the shop's language).
  if (error instanceof ApiHttpError && error.status === 0) return i18n.t("common:connection.unreachable");
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const cleaned = raw.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, "").trim();
  return validationMessage(cleaned) ?? (cleaned || fallback);
}
