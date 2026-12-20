/** Zod's generic messages say nothing useful to a person; our schemas' own messages do. */
const GENERIC = /^(Required|Invalid input|Expected .+, received .+|Invalid (enum value|type).*)$/i;

/**
 * A refused input travels from the backend as Zod's JSON list of issues. Its messages worth showing
 * ("Quantity must be greater than 0"), none if they are all generic, or null when `text` isn't such a list.
 */
export function validationMessages(text: string): string[] | null {
  if (!text.startsWith("[")) return null;
  try {
    const issues = JSON.parse(text) as { message?: unknown }[];
    if (!Array.isArray(issues) || issues.length === 0) return null;
    const messages = issues.map((i) => (typeof i?.message === "string" ? i.message.trim() : ""));
    return [...new Set(messages)].filter((m) => m && !GENERIC.test(m));
  } catch {
    return null;
  }
}
