import * as XLSX from "xlsx";
import { MAX_IMPORT_ROWS } from "@business-suite/core/client";
import { buildCsv } from "./csv";

export type TableFormat = "xlsx" | "csv";

export interface TableColumn<T> {
  header: string;
  get: (row: T) => unknown;
}

/** Imported files come from outside the shop: keep them small (plans/research/import-export.md). */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export class SpreadsheetError extends Error {
  constructor(readonly code: "tooBig" | "empty" | "tooManyRows" | "unreadable") {
    super(code);
  }
}

export interface Sheet {
  /** Header cells of the first row, trimmed, blanks removed. */
  headers: string[];
  /** Each data row keyed by header (blank rows dropped). */
  rows: Record<string, unknown>[];
}

/**
 * Reads the first sheet of an .xlsx, .xls or .csv file. Cells come back as values — formulas
 * are never evaluated — and dates as text so nothing is reinterpreted.
 */
export async function readSpreadsheet(file: File): Promise<Sheet> {
  if (file.size > MAX_FILE_BYTES) throw new SpreadsheetError("tooBig");
  let workbook: XLSX.WorkBook;
  try {
    // CSV is read as plain text so phone numbers and codes keep their leading zeros.
    const isCsv = /\.csv$/i.test(file.name) || file.type === "text/csv";
    workbook = XLSX.read(await file.arrayBuffer(), {
      type: "array",
      cellFormula: false,
      cellHTML: false,
      raw: isCsv,
      dense: true,
    });
  } catch {
    throw new SpreadsheetError("unreadable");
  }
  const sheet = workbook.Sheets[workbook.SheetNames[0] ?? ""];
  if (!sheet) throw new SpreadsheetError("empty");
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "", blankrows: false });
  const [headerRow, ...body] = matrix;
  const headers = (headerRow ?? []).map((h) => String(h).trim());
  if (!headers.some(Boolean) || body.length === 0) throw new SpreadsheetError("empty");
  if (body.length > MAX_IMPORT_ROWS) throw new SpreadsheetError("tooManyRows");
  const rows = body.map((cells) => Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""]).filter(([h]) => h)));
  return { headers: headers.filter(Boolean), rows };
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Saves a table as Excel or CSV. Money columns should return plain rupee numbers (`csvMoney`)
 * so Excel can sum them. Excel cells are written as values (text/number), never formulas;
 * the CSV writer quotes formula-looking text.
 */
export function downloadTable<T>(name: string, columns: TableColumn<T>[], rows: T[], format: TableFormat) {
  if (format === "csv") {
    download(new Blob([buildCsv(columns, rows)], { type: "text/csv;charset=utf-8;" }), `${name}.csv`);
    return;
  }
  const cell = (v: unknown) => (v == null ? "" : typeof v === "number" ? (Number.isFinite(v) ? v : "") : String(v));
  const sheet = XLSX.utils.aoa_to_sheet([columns.map((c) => c.header), ...rows.map((r) => columns.map((c) => cell(c.get(r))))]);
  sheet["!cols"] = columns.map((c) => ({ wch: Math.min(40, Math.max(10, c.header.length + 2)) }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, name.slice(0, 31));
  XLSX.writeFile(workbook, `${name}.xlsx`, { compression: true });
}
