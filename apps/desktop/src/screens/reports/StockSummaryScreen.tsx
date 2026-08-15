import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { DataTable, MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { StockSummaryRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { exportToCsv } from "../../lib/csv";

export function StockSummaryScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const { data } = useQuery({
    queryKey: ["reports", "stock-summary"],
    queryFn: () => window.api.getStockSummary(),
  });

  return (
    <ReportShell
      title={t("reports:stockSummary.title")}
      summary={<MetricCard label={t("reports:stockSummary.totalStockValue")} value={formatMoney(data?.totalStockValue ?? 0)} />}
      onExport={() =>
        data &&
        exportToCsv(
          "stock-summary.csv",
          [
            { header: t("reports:stockSummary.item"), get: (r: StockSummaryRow) => r.name },
            { header: t("reports:stockSummary.stockQty"), get: (r: StockSummaryRow) => r.currentStock },
            { header: t("reports:stockSummary.salePrice"), get: (r: StockSummaryRow) => formatMoney(r.salePrice) },
            { header: t("reports:stockSummary.stockValue"), get: (r: StockSummaryRow) => formatMoney(r.stockValue) },
          ],
          data.rows,
        )
      }
    >
      <DataTable<StockSummaryRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        columns={[
          { key: "name", header: t("reports:stockSummary.item"), render: (r) => r.name },
          { key: "stock", header: t("reports:stockSummary.stockQty"), align: "end", render: (r) => r.currentStock },
          { key: "salePrice", header: t("reports:stockSummary.salePrice"), align: "end", render: (r) => formatMoney(r.salePrice) },
          { key: "value", header: t("reports:stockSummary.stockValue"), align: "end", render: (r) => formatMoney(r.stockValue) },
        ]}
      />
    </ReportShell>
  );
}
