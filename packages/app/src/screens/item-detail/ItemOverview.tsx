import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BarChart, Card, CardTitle, Skeleton, cn } from "@business-suite/ui";
import { formatMoney, now } from "@business-suite/types";
import { chartBars } from "@business-suite/core/client";
import type { ItemPack, ItemWithStock } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { ItemBranchesCard } from "../../components/ItemBranchesCard";
import { categoryPath, useItemList } from "../../lib/item-lists";
import { formatDateLabel, type DateRange } from "../../lib/date-range";
import { taxTypeLabel } from "../../lib/tax";
import { useCan } from "../../lib/use-can";
import { useBranchCount } from "../../lib/use-branch-count";
import { useItemBills } from "./ItemBills";
import { SameFormulaCard } from "./SameFormulaCard";

/** All of time, for "last bought" (it may be older than the page's dates). */
const ALL_TIME: DateRange = { start: 0, end: Number.MAX_SAFE_INTEGER };

/** One label / value line in the item's cards. */
export function DetailRow({ label, value, hint }: { label: string; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <span className="text-body text-neutral-600">{label}</span>
      <span className="flex flex-col items-end text-end text-body font-medium text-neutral-900">
        {value}
        {hint && <span className="text-caption font-normal text-neutral-500">{hint}</span>}
      </span>
    </div>
  );
}

function DetailCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card>
      <CardTitle>{title}</CardTitle>
      <div className="mt-2 flex flex-col divide-y divide-neutral-100">{children}</div>
    </Card>
  );
}

/** The item's Overview tab: sales chart and stock on the left, price and details on the right. */
export function ItemOverview({
  item,
  range,
  unit,
  packs,
}: {
  item: ItemWithStock;
  range: DateRange;
  unit: string;
  packs: ItemPack[];
}) {
  const canSeeReports = useCan("reports.view");
  const multiBranch = useBranchCount() > 1;
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-col gap-4">
        {canSeeReports && <SalesChartCard itemId={item.id} range={range} />}
        {!item.isService && <StockByPlaceCard item={item} unit={unit} />}
        {multiBranch && <ItemBranchesCard itemId={item.id} />}
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <PriceCard item={item} unit={unit} />
        <SameFormulaCard item={item} />
        <InfoCard item={item} unit={unit} packs={packs} />
      </div>
    </div>
  );
}

function SalesChartCard({ itemId, range }: { itemId: string; range: DateRange }) {
  const { t } = useTranslation("items");
  const query = useItemBills(itemId, "sold", range);
  return (
    <Card>
      <CardTitle>{t("detail.chartTitle")}</CardTitle>
      <div className="mt-3">
        <QueryView query={query} compact loading={<Skeleton className="h-40 w-full" />}>
          {(rows) => {
            const first = rows.reduce((min, r) => Math.min(min, r.date), Infinity);
            const { bars, barsBy } = chartBars(range, now(), Number.isFinite(first) ? first : range.end);
            if (rows.length === 0 || bars.length === 0)
              return <p className="py-10 text-center text-body text-neutral-500">{t("detail.chartEmpty")}</p>;
            const data = bars.map((bar) => ({
              key: String(bar.start),
              label: new Date(bar.start).toLocaleDateString(
                "en-GB",
                barsBy === "day" ? { day: "numeric", month: "short" } : { month: "short", year: "2-digit" },
              ),
              value: rows.filter((r) => r.date >= bar.start && r.date < bar.end).reduce((sum, r) => sum + r.amount, 0),
            }));
            return <BarChart data={data} formatValue={formatMoney} label={t("detail.chartTitle")} />;
          }}
        </QueryView>
      </div>
    </Card>
  );
}

function StockByPlaceCard({ item, unit }: { item: ItemWithStock; unit: string }) {
  const { t } = useTranslation(["items", "common"]);
  const multiBranch = useBranchCount() > 1;
  const query = useQuery({
    queryKey: ["items", "stock-by-warehouse", item.id],
    queryFn: () => window.api.getItemStockByWarehouse(item.id),
  });
  const qty = (n: number) => (
    <span dir="ltr" className={cn("tabular-nums", n < 0 && "text-danger-700")}>
      {n} <span className="font-normal text-neutral-500">{unit}</span>
    </span>
  );
  return (
    <Card>
      <CardTitle>{t("items:stockByWarehouse")}</CardTitle>
      <div className="mt-2">
        <QueryView query={query} compact loading={<Skeleton className="h-24 w-full" />}>
          {(rows) => (
            <div className="flex flex-col divide-y divide-neutral-100">
              {rows.map((row) => (
                <DetailRow
                  key={row.warehouseId}
                  label={multiBranch && row.branchName ? `${row.branchName} · ${row.warehouseName}` : row.warehouseName}
                  value={qty(row.stock)}
                />
              ))}
              <div className="flex items-center justify-between pt-2.5 text-body font-semibold text-neutral-900">
                <span>{t("common:total")}</span>
                {qty(item.currentStock)}
              </div>
            </div>
          )}
        </QueryView>
      </div>
    </Card>
  );
}

/** The cost used for profit: average cost of the stock, else the last purchase price. */
export const itemCost = (item: ItemWithStock) => item.averageCost ?? item.purchasePrice ?? null;

function PriceCard({ item, unit }: { item: ItemWithStock; unit: string }) {
  const { t } = useTranslation("items");
  const canSeeCosts = useCan("costs.view") && !item.isService;
  const canSeePurchases = useCan("purchases.view");
  const canSeeReports = useCan("reports.view");
  const canSeeBought = canSeeCosts && canSeePurchases && canSeeReports;
  const bought = useItemBills(item.id, "bought", ALL_TIME, canSeeBought);
  const last = bought.data?.find((r) => r.kind === "purchase");
  const unknown = t("detail.averageCostUnknown");
  const cost = itemCost(item);
  const perItem = cost != null && item.salePrice > 0 ? item.salePrice - cost : null;

  return (
    <DetailCard title={t("detail.priceCard")}>
      <DetailRow label={t("detail.sellingPrice")} value={item.salePrice > 0 ? formatMoney(item.salePrice) : t("detail.notSet")} />
      {item.wholesalePrice != null && (
        <DetailRow
          label={t("form.wholesalePrice")}
          value={formatMoney(item.wholesalePrice)}
          hint={item.minWholesaleQty ? t("detail.wholesaleFrom", { count: item.minWholesaleQty, unit }) : undefined}
        />
      )}
      {canSeeCosts && (
        <DetailRow
          label={t("detail.averageCost")}
          value={item.averageCost != null ? formatMoney(item.averageCost) : unknown}
          hint={t("detail.averageCostShort")}
        />
      )}
      {canSeeCosts && (
        <DetailRow
          label={t("detail.lastPurchasePrice")}
          value={item.purchasePrice != null ? formatMoney(item.purchasePrice) : unknown}
          hint={last ? t("detail.lastBoughtFrom", { name: last.partyName ?? "—", date: formatDateLabel(last.date) }) : undefined}
        />
      )}
      {canSeeCosts && (
        <DetailRow
          label={t("detail.profitEach")}
          value={
            perItem == null ? (
              unknown
            ) : (
              <span className={cn("tabular-nums", perItem < 0 && "text-danger-700")}>{formatMoney(perItem)}</span>
            )
          }
          hint={
            perItem != null ? t("detail.marginPercent", { percent: Math.round((perItem / item.salePrice) * 100) }) : undefined
          }
        />
      )}
    </DetailCard>
  );
}

function InfoCard({ item, unit, packs }: { item: ItemWithStock; unit: string; packs: ItemPack[] }) {
  const { t } = useTranslation(["items", "common"]);
  const { data: categories = [] } = useItemList("categories");
  const { data: brands = [] } = useItemList("brands");
  const category = categories.find((c) => c.id === item.categoryId);
  const brand = brands.find((b) => b.id === item.brandId);
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const salesTax = status?.business.salesTaxEnabled ?? false;
  const { data: taxTypes = [] } = useQuery({
    queryKey: ["tax-types"],
    queryFn: () => window.api.listTaxTypes(),
    enabled: salesTax,
  });
  const tax = taxTypes.find((tt) => tt.id === item.taxTypeId) ?? taxTypes.find((tt) => tt.isDefault);
  const none = t("detail.none");

  return (
    <DetailCard title={t("detail.infoCard")}>
      <DetailRow label={t("columns.sku")} value={item.sku ? <span className="font-mono">{item.sku}</span> : none} />
      <DetailRow label={t("detail.type")} value={t(item.isService ? "form.service" : "form.product")} />
      <DetailRow label={t("form.category")} value={category ? categoryPath(category, categories) : none} />
      <DetailRow label={t("form.brand")} value={brand?.name ?? none} />
      <DetailRow
        label={t("form.unit")}
        value={unit || none}
        hint={packs.map((p) => t("detail.packSize", { pack: p.unitName, count: p.factor, unit })).join(" · ") || undefined}
      />
      {!item.isService && (
        <DetailRow
          label={t("form.minStockAlert")}
          value={item.minStockAlert != null ? `${item.minStockAlert} ${unit}` : t("detail.noAlert")}
        />
      )}
      {salesTax && <DetailRow label={t("form.taxType")} value={tax ? taxTypeLabel(t, tax) : none} />}
    </DetailCard>
  );
}
