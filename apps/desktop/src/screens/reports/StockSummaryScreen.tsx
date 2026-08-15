import { useQuery } from "@tanstack/react-query";
import { DataTable, MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { StockSummaryRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { exportToCsv } from "../../lib/csv";

export function StockSummaryScreen() {
  const { data } = useQuery({
    queryKey: ["reports", "stock-summary"],
    queryFn: () => window.api.getStockSummary(),
  });

  return (
    <ReportShell
      title="Stock Summary"
      summary={<MetricCard label="Total Stock Value" value={formatMoney(data?.totalStockValue ?? 0)} />}
      onExport={() =>
        data &&
        exportToCsv(
          "stock-summary.csv",
          [
            { header: "Item", get: (r: StockSummaryRow) => r.name },
            { header: "Stock Qty", get: (r: StockSummaryRow) => r.currentStock },
            { header: "Sale Price", get: (r: StockSummaryRow) => formatMoney(r.salePrice) },
            { header: "Stock Value", get: (r: StockSummaryRow) => formatMoney(r.stockValue) },
          ],
          data.rows,
        )
      }
    >
      <DataTable<StockSummaryRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        columns={[
          { key: "name", header: "Item", render: (r) => r.name },
          { key: "stock", header: "Stock Qty", align: "end", render: (r) => r.currentStock },
          { key: "salePrice", header: "Sale Price", align: "end", render: (r) => formatMoney(r.salePrice) },
          { key: "value", header: "Stock Value", align: "end", render: (r) => formatMoney(r.stockValue) },
        ]}
      />
    </ReportShell>
  );
}
