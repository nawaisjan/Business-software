import * as React from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { ZodTypeAny } from "zod";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Button, Card, DataTable, EmptyState, Select, cn, useToast } from "@business-suite/ui";
import type { DuplicateMode, ImportResult } from "@business-suite/core";
import { MAX_IMPORT_ROWS } from "@business-suite/core/client";
import { downloadTable, readSpreadsheet, SpreadsheetError, type Sheet } from "../lib/spreadsheet";
import { useErrorToast } from "../lib/use-error-toast";

export interface ImportField {
  key: string;
  label: string;
  required?: boolean;
  /** Other header names this column often has (English, Urdu, other apps). */
  synonyms: string[];
  /** Example value for the template's sample row. */
  example?: string | number;
}

export interface ImportWizardProps {
  fields: ImportField[];
  /** The same row schema core validates with, for the preview. */
  schema: ZodTypeAny;
  /** File name (no extension) for the template and the problems file. */
  name: string;
  /** How duplicates are matched, in a sentence. */
  duplicateHint: string;
  /** Extra settings shown with the duplicates choice (e.g. default party type). */
  options?: React.ReactNode;
  onImport: (rows: Record<string, unknown>[], duplicates: DuplicateMode) => Promise<ImportResult>;
  onImported?: () => void;
}

/** Select value for "this field isn't in the file" (Radix Select can't use ""). */
const NOT_IN_FILE = "__none__";

/** "Item Name" / "item_name" / "ITEM-NAME" → "itemname" (Urdu letters kept). */
const headerKey = (h: string) => h.toLowerCase().replace(/[\s_\-.()/:#]/g, "");

function autoMap(fields: ImportField[], headers: string[]): Record<string, string> {
  const used = new Set<string>();
  const mapping: Record<string, string> = {};
  for (const field of fields) {
    const wanted = [field.label, field.key, ...field.synonyms].map(headerKey);
    const header = headers.find((h) => !used.has(h) && wanted.includes(headerKey(h)));
    if (header) {
      mapping[field.key] = header;
      used.add(header);
    }
  }
  return mapping;
}

interface PreviewRow {
  /** Row number as Excel shows it (header is row 1). */
  rowNumber: number;
  values: Record<string, unknown>;
  problem: string | null;
}

/**
 * Upload → match columns → preview (with the duplicates choice) → result, for any import
 * (plans/research/import-export.md). Only valid rows are sent; problems can be downloaded
 * as a file to fix and import again.
 */
export function ImportWizard({ fields, schema, name, duplicateHint, options, onImport, onImported }: ImportWizardProps) {
  const { t } = useTranslation(["import", "common"]);
  const showError = useErrorToast();
  const toast = useToast();
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = React.useState<(Sheet & { fileName: string }) | null>(null);
  const [mapping, setMapping] = React.useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = React.useState<DuplicateMode>("skip");
  const [result, setResult] = React.useState<(ImportResult & { problems: PreviewRow[] }) | null>(null);

  const preview: PreviewRow[] = React.useMemo(() => {
    if (!sheet) return [];
    return sheet.rows.map((row, i) => {
      const values: Record<string, unknown> = {};
      for (const f of fields) {
        const header = mapping[f.key];
        const cell = header ? row[header] : undefined;
        if (cell !== undefined && String(cell).trim() !== "") values[f.key] = typeof cell === "string" ? cell.trim() : cell;
      }
      const parsed = schema.safeParse(values);
      return {
        rowNumber: i + 2,
        values,
        problem: parsed.success ? null : (parsed.error.issues[0]?.message ?? t("import:invalidRow")),
      };
    });
  }, [sheet, mapping, fields, schema, t]);

  const valid = preview.filter((r) => !r.problem);
  const missingRequired = fields.filter((f) => f.required && !mapping[f.key]);

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await onImport(
        valid.map((r) => r.values),
        duplicates,
      );
      // The server numbers errors by position in what it received; translate back to file rows.
      const serverProblems = res.errors.map((e) => ({
        ...valid[e.row - 1]!,
        problem: e.message,
      }));
      return {
        ...res,
        problems: [...preview.filter((r) => r.problem), ...serverProblems].sort((a, b) => a.rowNumber - b.rowNumber),
      };
    },
    onSuccess: (res) => {
      setResult(res);
      setSheet(null);
      onImported?.();
    },
    onError: (e) => showError(e, t("import:failed")),
  });

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setResult(null);
    try {
      const read = await readSpreadsheet(file);
      setSheet({ ...read, fileName: file.name });
      setMapping(autoMap(fields, read.headers));
    } catch (err) {
      setSheet(null);
      if (err instanceof SpreadsheetError) toast.error(t(`import:fileError.${err.code}`, { max: MAX_IMPORT_ROWS }));
      else showError(err, t("import:fileError.unreadable"));
    }
  }

  function downloadTemplate() {
    downloadTable(
      `${name}-template`,
      fields.map((f) => ({ header: f.label, get: () => f.example ?? "" })),
      [{}],
      "xlsx",
    );
  }

  function downloadProblems(rows: PreviewRow[]) {
    downloadTable(
      `${name}-problems`,
      [
        { header: t("import:row"), get: (r: PreviewRow) => r.rowNumber },
        ...fields.map((f) => ({
          header: f.label,
          get: (r: PreviewRow) => r.values[f.key] ?? "",
        })),
        {
          header: t("import:problem"),
          get: (r: PreviewRow) => r.problem ?? "",
        },
      ],
      rows,
      "xlsx",
    );
  }

  const fileInput = <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={pickFile} />;
  const uploadButton = (label: string, variant: "primary" | "outline" = "primary") => (
    <Button variant={variant} onClick={() => fileRef.current?.click()}>
      <Upload className="h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  );

  if (result) {
    return (
      <Card className="flex flex-col gap-4">
        {fileInput}
        <div className="flex items-center gap-2 text-headline text-success-700">
          <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          {t("import:done")}
        </div>
        <p className="text-body text-neutral-700">
          {t("import:counts", {
            created: result.created,
            updated: result.updated,
            skipped: result.skipped,
          })}
        </p>
        {result.problems.length > 0 && (
          <div className="flex flex-col gap-2 rounded-lg bg-warning-50 px-4 py-3 text-warning-800">
            <p className="flex items-center gap-2 text-body font-medium">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              {t("import:problemsCount", { count: result.problems.length })}
            </p>
            <ul className="max-h-40 overflow-y-auto text-caption">
              {result.problems.slice(0, 50).map((p) => (
                <li key={p.rowNumber}>
                  {t("import:rowProblem", {
                    row: p.rowNumber,
                    problem: p.problem,
                  })}
                </li>
              ))}
            </ul>
            <div>
              <Button size="sm" variant="outline" onClick={() => downloadProblems(result.problems)}>
                <Download className="h-4 w-4" aria-hidden="true" />
                {t("import:downloadProblems")}
              </Button>
            </div>
          </div>
        )}
        <div>{uploadButton(t("import:another"), "outline")}</div>
      </Card>
    );
  }

  if (!sheet) {
    return (
      <Card>
        {fileInput}
        <EmptyState
          icon={FileSpreadsheet}
          title={t("import:start.title")}
          description={t("import:start.description", { max: MAX_IMPORT_ROWS })}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {uploadButton(t("import:choose"))}
              <Button variant="outline" onClick={downloadTemplate}>
                <Download className="h-4 w-4" aria-hidden="true" />
                {t("import:template")}
              </Button>
            </div>
          }
        />
      </Card>
    );
  }

  const shown = preview.slice(0, 200);
  return (
    <div className="flex flex-col gap-6">
      {fileInput}
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-headline text-neutral-900">{t("import:map.title")}</h2>
            <p className="text-caption text-neutral-500">
              {t("import:map.description", {
                file: sheet.fileName,
                count: sheet.rows.length,
              })}
            </p>
          </div>
          {uploadButton(t("import:chooseOther"), "outline")}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {fields.map((f) => (
            <Select
              key={f.key}
              label={f.label}
              required={f.required}
              value={mapping[f.key] ?? NOT_IN_FILE}
              onValueChange={(header) =>
                setMapping((m) => ({
                  ...m,
                  [f.key]: header === NOT_IN_FILE ? "" : header,
                }))
              }
              options={[
                { value: NOT_IN_FILE, label: t("import:map.notInFile") },
                ...sheet.headers.map((h) => ({ value: h, label: h })),
              ]}
            />
          ))}
        </div>
        {missingRequired.length > 0 && (
          <p role="alert" className="text-caption text-danger-600">
            {t("import:map.missing", {
              fields: missingRequired.map((f) => f.label).join(", "),
            })}
          </p>
        )}
      </Card>

      <Card className="flex flex-col gap-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-body font-medium text-neutral-800">{t("import:duplicates.title")}</legend>
          <p className="text-caption text-neutral-500">{duplicateHint}</p>
          {(["skip", "update"] as const).map((mode) => (
            <label
              key={mode}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3",
                duplicates === mode ? "border-accent-500 bg-accent-50" : "border-neutral-200",
              )}
            >
              <input
                type="radio"
                name="duplicates"
                checked={duplicates === mode}
                onChange={() => setDuplicates(mode)}
                className="mt-1 accent-accent-600"
              />
              <span className="flex flex-col">
                <span className="text-body font-medium text-neutral-900">{t(`import:duplicates.${mode}`)}</span>
                <span className="text-caption text-neutral-500">{t(`import:duplicates.${mode}Hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {options}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body text-neutral-700">
          {t("import:preview.counts", {
            valid: valid.length,
            count: preview.length,
          })}
          {preview.length > shown.length && (
            <span className="text-caption text-neutral-500"> · {t("import:preview.showing", { count: shown.length })}</span>
          )}
        </p>
        <Button
          disabled={missingRequired.length > 0 || valid.length === 0}
          isLoading={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          {t("import:submit", { count: valid.length })}
        </Button>
      </div>
      <DataTable<PreviewRow>
        rows={shown}
        getRowId={(r) => String(r.rowNumber)}
        columns={[
          { key: "row", header: t("import:row"), render: (r) => r.rowNumber },
          ...fields
            .filter((f) => mapping[f.key])
            .map((f) => ({
              key: f.key,
              header: f.label,
              render: (r: PreviewRow) => String(r.values[f.key] ?? ""),
            })),
          {
            key: "problem",
            header: t("import:problem"),
            render: (r) =>
              r.problem ? (
                <span className="text-danger-600">{r.problem}</span>
              ) : (
                <CheckCircle2 className="h-4 w-4 text-success-600" aria-label={t("import:ok")} />
              ),
          },
        ]}
      />
    </div>
  );
}
