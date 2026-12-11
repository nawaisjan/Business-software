import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import { Button, DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { StockSummaryRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";
import { useCan } from "../../lib/use-can";
import { BranchFilter, useBranchView } from "../../components/BranchFilter";

export function StockSummaryScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const canManageItems = useCan("items.manage");
  const { branchId } = useBranchView();
  const stockQuery = useQuery({
    queryKey: ["reports", "stock-summary", branchId],
    queryFn: () => window.api.getStockSummary(branchId),
  });
  const { data } = stockQuery;

  return (
    <ReportShell
      title={t("reports:stockSummary.title")}
      query={stockQuery}
      toolbar={<BranchFilter />}
      skeleton={{ cards: 1, columns: 4 }}
      summary={
        <StatCard>
          <Stat label={t("reports:stockSummary.totalStockValue")} value={formatMoney(data?.totalStockValue ?? 0)} />
        </StatCard>
      }
      onExport={(format) =>
        data &&
        downloadTable(
          "stock-summary",
          [
            {
              header: t("reports:stockSummary.item"),
              get: (r: StockSummaryRow) => r.name,
            },
            {
              header: t("reports:stockSummary.stockQty"),
              get: (r: StockSummaryRow) => r.currentStock,
            },
            {
              header: t("reports:stockSummary.salePrice"),
              get: (r: StockSummaryRow) => csvMoney(r.salePrice),
            },
            {
              header: t("reports:stockSummary.stockValue"),
              get: (r: StockSummaryRow) => csvMoney(r.stockValue),
            },
          ],
          data.rows,
          format,
        )
      }
    >
      <DataTable<StockSummaryRow>
        rows={data?.rows ?? []}
        getRowId={(r) => r.id}
        emptyState={
          <EmptyState
            icon={Package}
            title={t("reports:stockSummary.emptyTitle")}
            description={t("reports:stockSummary.emptyDescription")}
            action={
              canManageItems && (
                <Button asChild>
                  <Link to="/items">{t("reports:stockSummary.goToItems")}</Link>
                </Button>
              )
            }
          />
        }
        columns={[
          {
            key: "name",
            header: t("reports:stockSummary.item"),
            render: (r) => r.name,
          },
          {
            key: "stock",
            header: t("reports:stockSummary.stockQty"),
            align: "end",
            render: (r) => r.currentStock,
          },
          {
            key: "salePrice",
            header: t("reports:stockSummary.salePrice"),
            align: "end",
            render: (r) => formatMoney(r.salePrice),
          },
          {
            key: "value",
            header: t("reports:stockSummary.stockValue"),
            align: "end",
            render: (r) => formatMoney(r.stockValue),
          },
        ]}
      />
    </ReportShell>
  );
}
