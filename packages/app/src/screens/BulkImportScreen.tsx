import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { importItemRowSchema } from "@business-suite/core/client";
import { ImportWizard, type ImportField } from "../components/ImportWizard";
import { invalidateBusinessData } from "../lib/invalidate";
import { PageHeader } from "../components/PageHeader";
import { useFeature } from "../lib/features";

/** Items from Excel or CSV (plans/research/import-export.md). */
export function BulkImportScreen() {
  const { t } = useTranslation(["bulkImport", "import"]);
  const queryClient = useQueryClient();
  const trackFormula = useFeature("trackFormula");
  const fields: ImportField[] = [
    {
      key: "name",
      label: t("bulkImport:fields.name"),
      required: true,
      synonyms: ["item", "itemname", "product", "productname", "description", "نام", "آئٹم"],
      example: "Panadol 500mg",
    },
    {
      key: "sku",
      label: t("bulkImport:fields.sku"),
      synonyms: ["code", "itemcode", "productcode", "barcode", "kod"],
      example: "PAN-500",
    },
    { key: "category", label: t("bulkImport:fields.category"), synonyms: ["group", "itemgroup", "قسم"], example: "Medicines" },
    { key: "unit", label: t("bulkImport:fields.unit"), synonyms: ["uom", "unitname"], example: "Strip" },
    {
      key: "salePrice",
      label: t("bulkImport:fields.salePrice"),
      required: true,
      synonyms: ["price", "sellingprice", "saleprice", "rate", "mrp", "retailprice", "قیمت"],
      example: 35,
    },
    {
      key: "purchasePrice",
      label: t("bulkImport:fields.purchasePrice"),
      synonyms: ["cost", "costprice", "buyprice", "purchaserate"],
      example: 20,
    },
    {
      key: "openingStock",
      label: t("bulkImport:fields.openingStock"),
      synonyms: ["stock", "qty", "quantity", "stockqty", "currentstock", "مقدار"],
      example: 100,
    },
    {
      key: "minStockAlert",
      label: t("bulkImport:fields.reorderLevel"),
      synonyms: ["minstockalert", "minstock", "lowstockalert", "reorderpoint", "reorder"],
      example: 20,
    },
    {
      key: "taxType",
      label: t("bulkImport:fields.taxType"),
      synonyms: ["tax", "taxtype", "taxrate", "gst", "salestax", "ٹیکس"],
      example: "Standard",
    },
    {
      key: "hsCode",
      label: t("bulkImport:fields.hsCode"),
      synonyms: ["hscode", "hs", "pctcode", "pct", "hsncode", "hsn"],
      example: "3401.1100",
    },
    ...(trackFormula
      ? [
          {
            key: "formula",
            label: t("bulkImport:fields.formula"),
            synonyms: ["formula", "salt", "salts", "generic", "genericname", "composition", "فارمولا"],
            example: "Paracetamol 500mg + Caffeine 65mg",
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("bulkImport:title")} back={{ to: "/items", label: t("items:detail.back") }} />
      <p className="-mt-2 text-body text-neutral-600">{t("bulkImport:subtitle")}</p>
      <ImportWizard
        fields={fields}
        schema={importItemRowSchema}
        name="items"
        duplicateHint={t("bulkImport:duplicateHint")}
        onImport={(rows, duplicates) => window.api.importItems(rows, duplicates)}
        onImported={() => {
          invalidateBusinessData(queryClient);
          // Unit, Category and Formula cells can add entries to the shop's lists.
          for (const kind of ["units", "categories", "salts"]) void queryClient.invalidateQueries({ queryKey: [kind] });
        }}
      />
    </div>
  );
}
