/**
 * react-hook-form `setValueAs` for numeric inputs. Use instead of `valueAsNumber: true`,
 * which turns a cleared field into NaN — and Zod rejects NaN even for `.optional()` /
 * `.default()` fields, blocking the whole form. Here a blank field becomes `undefined`,
 * so optional fields stay unset, defaulted fields take their default, and required
 * fields get a normal "Required" error.
 */
export function toOptionalNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Spread into `register(name, numberField)` for numeric inputs. */
export const numberField = { setValueAs: toOptionalNumber } as const;
