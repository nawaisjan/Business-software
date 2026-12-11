/**
 * Excel-friendly CSV:
 * - UTF-8 BOM so Excel on Windows reads non-English text (e.g. Urdu names) correctly.
 * - Numbers are written as plain numbers (no "Rs", no grouping) so Excel can sum them —
 *   money columns should return `csvMoney(paisa)`, not a formatted string.
 * - Text that Excel would treat as a formula (=, +, -, @, tab, CR) is prefixed with a
 *   quote, so a customer named "=HYPERLINK(...)" can't run anything when opened.
 * - CRLF line endings, which Excel expects.
 */
const BOM = "﻿";
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let str = String(value);
  if (FORMULA_TRIGGER.test(str)) str = `'${str}`;
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

/** Paisa → rupees as a plain number for a CSV money column. */
export function csvMoney(paisa: number | null | undefined): number | "" {
  return paisa == null ? "" : paisa / 100;
}

export function buildCsv<T>(columns: { header: string; get: (row: T) => unknown }[], rows: T[]): string {
  const lines = [
    columns.map((c) => escapeCsvCell(c.header)).join(","),
    ...rows.map((row) => columns.map((c) => escapeCsvCell(c.get(row))).join(",")),
  ];
  return BOM + lines.join("\r\n");
}
