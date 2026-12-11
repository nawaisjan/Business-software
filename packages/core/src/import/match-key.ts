/** Case- and space-insensitive key for matching names and SKUs ("  Panadol 500MG" = "panadol 500mg"). */
export function textKey(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Digits only, so "0300-1234567" and "0300 1234567" match; Pakistani numbers written with
 * +92/0092 or without the leading 0 (3001234567) count as the same 0300… number.
 */
export function phoneKey(value: string | null | undefined): string {
  let digits = (value ?? "").replace(/\D/g, "");
  if (digits.startsWith("0092")) digits = digits.slice(4);
  else if (digits.startsWith("92") && digits.length === 12) digits = digits.slice(2);
  return /^3\d{9}$/.test(digits) ? `0${digits}` : digits;
}

/** Largest file an import accepts (rows), checked on screen and again in the main process. */
export const MAX_IMPORT_ROWS = 5000;

export type DuplicateMode = "skip" | "update";

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  /** Row numbers are 1-based positions in the rows sent. */
  errors: { row: number; message: string }[];
}
