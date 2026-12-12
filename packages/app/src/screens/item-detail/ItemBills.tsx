import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ReceiptText, ShoppingBag } from "lucide-react";
import { DataTable, EmptyState, SkeletonRows, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyItemBillRow } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { PurchaseDetailDrawer, SaleDetailDrawer } from "../../components/DocumentDrawers";
import { formatDateLabel, type DateRange } from "../../lib/date-range";

export type BillSide = "sold" | "bought";

/** Every bill that sold (or bought) one item in a period, returns as minus rows (core getPartyItemBills, no party). */
export function useItemBills(itemId: string, side: BillSide, range: DateRange, enabled = true) {
  return useQuery({
    queryKey: ["items", "bills", itemId, side, range.start, range.end],
    queryFn: () => window.api.getPartyItemBills({ itemId, side, dateStart: range.start, dateEnd: range.end }),
    enabled,
  });
}

/** Units and money the rows add up to (returns already negative). */
export const billTotals = (rows: PartyItemBillRow[]) =>
  rows.reduce((sum, r) => ({ units: sum.units + r.units, amount: sum.amount + r.amount }), { units: 0, amount: 0 });

/** An item's Sales or Purchases tab: one row per bill, tap to open it. */
export function ItemBills({ itemId, side, range, unit }: { itemId: string; side: BillSide; range: DateRange; unit: string }) {
  const { t } = useTranslation(["items", "reports", "common"]);
  const query = useItemBills(itemId, side, range);
  const [open, setOpen] = React.useState<PartyItemBillRow | null>(null);
  const isSale = (r: PartyItemBillRow) => r.kind === "sale" || r.kind === "saleReturn";
  const qty = (units: number) => (
    <span dir="ltr" className={cn("tabular-nums", units < 0 && "text-danger-700")}>
      {units} <span className="text-neutral-500">{unit}</span>
    </span>
  );

  return (
    <>
      <QueryView query={query} loading={<SkeletonRows rows={5} columns={5} />}>
        {(rows) => {
          if (rows.length === 0)
            return (
              <EmptyState
                icon={side === "sold" ? ReceiptText : ShoppingBag}
                title={t(side === "sold" ? "items:detail.bills.noSales" : "items:detail.bills.noPurchases")}
                description={t("items:detail.bills.otherDates")}
              />
            );
          const total = billTotals(rows);
          return (
            <DataTable<PartyItemBillRow>
              rows={rows}
              getRowId={(r) => r.id}
              onRowClick={(r) => r.billId && setOpen(r)}
              isRowClickable={(r) => !!r.billId}
              columns={[
                { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date), mobile: "detail" },
                {
                  key: "bill",
                  header: t("items:detail.bills.bill"),
                  render: (r) => (
                    <span className={cn(r.units < 0 && "text-danger-700")}>
                      {[t(`reports:partyItems.kind.${r.kind}`), r.number].filter(Boolean).join(" ")}
                    </span>
                  ),
                  mobile: "detail",
                },
                {
                  key: "party",
                  header: t(side === "sold" ? "items:detail.bills.customer" : "items:detail.bills.supplier"),
                  render: (r) => r.partyName ?? (side === "sold" ? t("common:walkInCustomer") : "—"),
                  mobile: "title",
                },
                {
                  key: "qty",
                  header: t("items:detail.bills.qty"),
                  align: "end",
                  render: (r) => qty(r.units),
                  mobile: "labelled",
                },
                {
                  key: "price",
                  header: t(side === "sold" ? "items:detail.bills.price" : "items:detail.bills.cost"),
                  align: "end",
                  render: (r) => (r.units !== 0 ? formatMoney(Math.round(r.amount / r.units)) : "—"),
                  mobile: "hidden",
                },
                {
                  key: "amount",
                  header: t("items:detail.bills.amount"),
                  align: "end",
                  render: (r) => (
                    <span className={cn("tabular-nums", r.amount < 0 && "text-danger-700")}>{formatMoney(r.amount)}</span>
                  ),
                  mobile: "value",
                },
              ]}
              totals={{ label: t("common:total"), values: { qty: qty(total.units), amount: formatMoney(total.amount) } }}
            />
          );
        }}
      </QueryView>
      <SaleDetailDrawer saleId={open && isSale(open) ? open.billId : null} onClose={() => setOpen(null)} />
      <PurchaseDetailDrawer purchaseId={open && !isSale(open) ? open.billId : null} onClose={() => setOpen(null)} />
    </>
  );
}
