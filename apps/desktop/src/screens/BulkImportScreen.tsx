import * as React from "react";
import * as XLSX from "xlsx";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download, Upload, FileSpreadsheet, CheckCircle2 } from "lucide-react";
import { Button, Card, DataTable, EmptyState } from "@business-suite/ui";
import { bulkImportItemRowSchema, type BulkImportItemRow } from "@business-suite/core/client";
import type { BulkCreateItemsResult } from "@business-suite/core";

const TEMPLATE_HEADERS = [
  "Name",
  "SKU",
  "Category",
  "Unit",
  "Sale Price",
  "Purchase Price",
  "Opening Stock",
  "Min Stock Alert",
] as const;

const HEADER_TO_FIELD: Record<(typeof TEMPLATE_HEADERS)[number], keyof BulkImportItemRow> = {
  Name: "name",
  SKU: "sku",
  Category: "category",
  Unit: "unit",
  "Sale Price": "salePrice",
  "Purchase Price": "purchasePrice",
  "Opening Stock": "openingStock",
  "Min Stock Alert": "minStockAlert",
};

interface ParsedRow {
  raw: Record<string, unknown>;
  error: string | null;
}

function downloadTemplate() {
  const sheet = XLSX.utils.aoa_to_sheet([[...TEMPLATE_HEADERS]]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Items");
  XLSX.writeFile(workbook, "item-import-template.xlsx");
}

function parseWorkbook(buffer: ArrayBuffer): ParsedRow[] {
  const workbook = XLSX.read(buffer, { type: "array" });
  const sheet = workbook.Sheets[workbook.SheetNames[0]!];
  const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet!, { defval: "" });

  return sheetRows.map((sheetRow) => {
    const mapped: Record<string, unknown> = {};
    for (const header of TEMPLATE_HEADERS) {
      const value = sheetRow[header];
      if (value !== "") mapped[HEADER_TO_FIELD[header]] = value;
    }
    const parsed = bulkImportItemRowSchema.safeParse(mapped);
    return { raw: mapped, error: parsed.success ? null : (parsed.error.issues[0]?.message ?? "Invalid row") };
  });
}

export function BulkImportScreen() {
  const { t } = useTranslation(["bulkImport", "common"]);
  const queryClient = useQueryClient();
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [rows, setRows] = React.useState<ParsedRow[]>([]);
  const [result, setResult] = React.useState<BulkCreateItemsResult | null>(null);

  const importMutation = useMutation({
    mutationFn: (data: unknown[]) => window.api.bulkCreateItems(data),
    onSuccess: (res) => {
      setResult(res);
      queryClient.invalidateQueries({ queryKey: ["items"] });
    },
  });

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setResult(null);
    const buffer = await file.arrayBuffer();
    setRows(parseWorkbook(buffer));
  }

  const validCount = rows.filter((r) => !r.error).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <h1 className="text-display text-neutral-900">{t("bulkImport:title")}</h1>
        <div className="flex gap-2">
          <Button variant="outline" onClick={downloadTemplate}>
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("bulkImport:downloadTemplate")}
          </Button>
          <Button onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            {t("bulkImport:uploadExcelFile")}
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            className="hidden"
            onChange={handleFileSelected}
          />
        </div>
      </div>

      {result && (
        <Card className="flex flex-col gap-2 border-success-200 bg-success-50">
          <div className="flex items-center gap-2 text-body font-medium text-success-700">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {t("bulkImport:importedCount", { count: result.createdCount })}
          </div>
          {result.errors.length > 0 && (
            <ul className="text-caption text-danger-600">
              {result.errors.map((e) => (
                <li key={e.row}>{t("bulkImport:rowError", { row: e.row, message: e.message })}</li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {rows.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title={t("bulkImport:emptyState.title")}
          description={t("bulkImport:emptyState.description")}
        />
      ) : (
        <>
          <p className="text-body text-neutral-600">
            {t("bulkImport:rowsValid", { valid: validCount, count: rows.length })}
          </p>
          <DataTable<ParsedRow & { index: number }>
            rows={rows.map((r, index) => ({ ...r, index }))}
            getRowId={(r) => String(r.index)}
            columns={[
              { key: "row", header: t("bulkImport:columns.row"), render: (r) => r.index + 1 },
              { key: "name", header: t("common:name"), render: (r) => String(r.raw.name ?? "") },
              { key: "sku", header: t("bulkImport:columns.sku"), render: (r) => String(r.raw.sku ?? "") },
              {
                key: "salePrice",
                header: t("bulkImport:columns.salePrice"),
                align: "end",
                render: (r) => String(r.raw.salePrice ?? ""),
              },
              {
                key: "openingStock",
                header: t("bulkImport:columns.openingStock"),
                align: "end",
                render: (r) => String(r.raw.openingStock ?? ""),
              },
              {
                key: "status",
                header: t("bulkImport:columns.status"),
                render: (r) =>
                  r.error ? (
                    <span className="text-danger-600">{r.error}</span>
                  ) : (
                    <span className="text-success-600">{t("bulkImport:valid")}</span>
                  ),
              },
            ]}
          />
          <Button
            className="self-start"
            disabled={validCount === 0}
            isLoading={importMutation.isPending}
            onClick={() => importMutation.mutate(rows.map((r) => r.raw))}
          >
            {t("bulkImport:importButton", { count: validCount })}
          </Button>
        </>
      )}
    </div>
  );
}
