import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { PackageCheck, ShoppingCart } from "lucide-react";
import { Button, Card, ConfirmDialog, DataTable, EmptyState, Input, cn, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ReorderRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { toPickedItem } from "../../components/ItemPicker";
import { csvMoney } from "../../lib/csv";
import { downloadTable } from "../../lib/spreadsheet";
import { useDraftStore } from "../../lib/draft-store";
import { newPurchaseLine, type PurchaseLine } from "../../lib/purchase-draft";
import { useCan } from "../../lib/use-can";
import { useItemsTabs } from "../../components/ItemsTabs";
import { useItemList } from "../../lib/item-lists";
import { useItemPacks } from "../../lib/line-packs";

interface SupplierGroup {
  supplierId: string | null;
  supplierName: string | null;
  rows: ReorderRow[];
}

function bySupplier(rows: ReorderRow[]): SupplierGroup[] {
  const groups = new Map<string, SupplierGroup>();
  for (const r of rows) {
    const key = r.supplierId ?? "";
    const group = groups.get(key) ?? {
      supplierId: r.supplierId,
      supplierName: r.supplierName,
      rows: [],
    };
    group.rows.push(r);
    groups.set(key, group);
  }
  // Known suppliers first (most urgent first, as the rows already are); "no supplier yet" last.
  return [...groups.values()].sort((a, b) => Number(!a.supplierId) - Number(!b.supplierId));
}

/**
 * Items → Reorder: what's running out and what to buy (plans/research/insights.md), grouped by the supplier
 * it was last bought from. "Create purchase" fills a purchase draft with the group's items (or only the
 * ticked ones) at the order quantities, which can be changed here first — nothing is saved here.
 */
export function ReorderScreen() {
  const { t } = useTranslation(["reports", "items", "common"]);
  const tabs = useItemsTabs();
  const navigate = useNavigate();
  const canBuy = useCan("purchases.create");
  const query = useQuery({
    queryKey: ["reports", "reorder"],
    queryFn: () => window.api.getReorderList(),
  });
  const { data: units = [] } = useItemList("units");
  const packs = useItemPacks();
  const [pending, setPending] = React.useState<SupplierGroup | null>(null);
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  // Order quantities typed over the suggestion, by item.
  const [orderQty, setOrderQty] = React.useState<Record<string, number>>({});
  const rows = query.data ?? [];
  const qtyOf = (r: ReorderRow) => orderQty[r.itemId] ?? r.suggestedQty;
  /** What "Create purchase" buys from a group: the ticked items, or all of them; never a zero quantity. */
  const toBuy = (group: SupplierGroup) => {
    const ticked = group.rows.filter((r) => selected.has(r.itemId));
    return (ticked.length > 0 ? ticked : group.rows).filter((r) => qtyOf(r) > 0);
  };
  const groups = bySupplier(rows);

  function startPurchase(group: SupplierGroup) {
    const draft = useDraftStore.getState();
    const lines: PurchaseLine[] = toBuy(group).map((r) =>
      newPurchaseLine(
        toPickedItem(
          {
            id: r.itemId,
            name: r.name,
            sku: r.sku,
            salePrice: r.salePrice,
            purchasePrice: r.lastCost,
            unitId: r.unitId,
            taxTypeId: r.taxTypeId,
          },
          units,
          packs,
        ),
        qtyOf(r),
      ),
    );
    draft.clear("purchase");
    draft.setValue("purchase.party", group.supplierId ? { id: group.supplierId, name: group.supplierName ?? "" } : null);
    draft.setValue("purchase.lines", lines);
    navigate("/purchases/new");
  }

  function requestPurchase(group: SupplierGroup) {
    const existing = useDraftStore.getState().values["purchase.lines"];
    if (Array.isArray(existing) && existing.length > 0) setPending(group);
    else startPurchase(group);
  }

  /** Ticking within one supplier's table; the bar's button buys just the ticked items. */
  function groupSelection(group: SupplierGroup) {
    const ids = new Set(group.rows.map((r) => r.itemId));
    const ticked = group.rows.filter((r) => selected.has(r.itemId)).length;
    return {
      selected,
      onChange: (next: Set<string>) =>
        setSelected(new Set([...selected].filter((id) => !ids.has(id)).concat([...next].filter((id) => ids.has(id))))),
      bar: (
        <>
          <span className="font-medium">{t("reports:reorder.selected", { count: ticked })}</span>
          <Button size="sm" className="ms-auto" onClick={() => requestPurchase(group)} disabled={toBuy(group).length === 0}>
            <ShoppingCart className="h-4 w-4" aria-hidden="true" />
            {t("reports:reorder.createPurchaseCount", { count: toBuy(group).length })}
          </Button>
        </>
      ),
      selectPageLabel: t("reports:reorder.selectAll"),
      selectRowLabel: t("reports:reorder.selectRow"),
      clearLabel: t("reports:reorder.clearSelection"),
    };
  }

  return (
    <ReportShell
      title={t("items:title")}
      tabs={tabs}
      query={query}
      skeleton={{ cards: 2, columns: 7 }}
      summary={
        <StatCard className="sm:grid-cols-2">
          <Stat
            label={t("reports:reorder.outCount")}
            value={String(rows.filter((r) => r.status === "out").length)}
            tone={rows.some((r) => r.status === "out") ? "negative" : "neutral"}
          />
          <Stat label={t("reports:reorder.lowCount")} value={String(rows.filter((r) => r.status === "low").length)} />
        </StatCard>
      }
      onExport={(format) =>
        downloadTable(
          "reorder-list",
          [
            {
              header: t("reports:reorder.supplier"),
              get: (r: ReorderRow) => r.supplierName ?? "",
            },
            {
              header: t("reports:reorder.item"),
              get: (r: ReorderRow) => r.name,
            },
            {
              header: t("reports:reorder.stock"),
              get: (r: ReorderRow) => r.stock,
            },
            {
              header: t("reports:reorder.level"),
              get: (r: ReorderRow) => r.reorderLevel ?? "",
            },
            {
              header: t("reports:reorder.perDay"),
              get: (r: ReorderRow) => r.avgDailySales.toFixed(1),
            },
            {
              header: t("reports:reorder.order"),
              get: (r: ReorderRow) => r.suggestedQty,
            },
            {
              header: t("reports:reorder.lastCost"),
              get: (r: ReorderRow) => (r.lastCost != null ? csvMoney(r.lastCost) : ""),
            },
          ],
          rows,
          format,
        )
      }
    >
      {rows.length === 0 ? (
        <EmptyState
          icon={PackageCheck}
          title={t("reports:reorder.emptyTitle")}
          description={t("reports:reorder.emptyDescription")}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((group) => (
            <Card key={group.supplierId ?? "none"} className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-body font-semibold text-neutral-900">
                    {group.supplierName ?? t("reports:reorder.noSupplier")}
                  </h2>
                  <p className="text-caption text-neutral-500">
                    {t("reports:reorder.groupMeta", {
                      count: group.rows.length,
                      cost: formatMoney(group.rows.reduce((s, r) => s + (r.lastCost ?? 0) * qtyOf(r), 0)),
                    })}
                  </p>
                </div>
                {canBuy && (
                  <Button onClick={() => requestPurchase(group)} disabled={toBuy(group).length === 0}>
                    <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                    {t("reports:reorder.createPurchase")}
                  </Button>
                )}
              </div>
              <DataTable<ReorderRow>
                rows={group.rows}
                getRowId={(r) => r.itemId}
                selection={canBuy ? groupSelection(group) : undefined}
                columns={[
                  {
                    key: "item",
                    header: t("reports:reorder.item"),
                    render: (r) => (
                      <span className="flex flex-col">
                        {r.name}
                        <span className={cn("text-caption", r.status === "out" ? "text-danger-600" : "text-warning-700")}>
                          {t(r.status === "out" ? "reports:reorder.out" : "reports:reorder.low")}
                        </span>
                      </span>
                    ),
                  },
                  {
                    key: "stock",
                    header: t("reports:reorder.stock"),
                    align: "end",
                    render: (r) => r.stock,
                  },
                  {
                    key: "level",
                    header: t("reports:reorder.level"),
                    align: "end",
                    render: (r) => r.reorderLevel ?? "—",
                  },
                  {
                    key: "perDay",
                    header: t("reports:reorder.perDay"),
                    align: "end",
                    render: (r) => (r.avgDailySales > 0 ? r.avgDailySales.toFixed(1) : "—"),
                  },
                  {
                    key: "daysLeft",
                    header: t("reports:reorder.daysLeft"),
                    align: "end",
                    render: (r) => (r.daysLeft == null ? "—" : t("reports:reorder.days", { count: r.daysLeft })),
                  },
                  {
                    key: "order",
                    header: t("reports:reorder.order"),
                    align: "end",
                    render: (r) =>
                      canBuy ? (
                        <Input
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step="any"
                          value={qtyOf(r)}
                          onChange={(e) => setOrderQty((q) => ({ ...q, [r.itemId]: Math.max(0, Number(e.target.value) || 0) }))}
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label={t("reports:reorder.orderFor", { name: r.name })}
                          className="ms-auto w-24 text-end"
                        />
                      ) : (
                        <span className="font-medium">{r.suggestedQty}</span>
                      ),
                  },
                  {
                    key: "lastCost",
                    header: t("reports:reorder.lastCost"),
                    align: "end",
                    render: (r) => (r.lastCost != null ? formatMoney(r.lastCost) : "—"),
                  },
                ]}
              />
            </Card>
          ))}
          <p className="text-caption text-neutral-500">{t("reports:reorder.howSuggested")}</p>
        </div>
      )}
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(open) => !open && setPending(null)}
        tone="default"
        title={t("reports:reorder.replaceTitle")}
        description={t("reports:reorder.replaceBody")}
        confirmLabel={t("reports:reorder.replace")}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => {
          if (pending) startPurchase(pending);
          setPending(null);
        }}
      />
    </ReportShell>
  );
}
