import { ApiHttpError } from "@business-suite/api";
import { validationMessages } from "@business-suite/core/client";
import i18n from "./i18n";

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
  // A refused form: the schema's own messages when it has them, otherwise a general "check the form".
  const refused = validationMessages(cleaned);
  if (refused) return refused.length > 0 ? refused.join(". ") : i18n.t("common:feedback.validationError");
  return cleaned || fallback;
}
