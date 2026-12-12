import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronRight, ReceiptText, ShoppingBag, Users } from "lucide-react";
import { DataTable, Drawer, EmptyState, SkeletonList, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyItemBillRow, PartyItemRow, PartyItemsQuery } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { PurchaseDetailDrawer, SaleDetailDrawer } from "../../components/DocumentDrawers";
import { ReportShell } from "../../components/ReportShell";
import { PartyPicker, type PickedParty } from "../../components/PartyPicker";
import { ToggleGroup } from "../../components/ToggleGroup";
import { BranchFilter, useBranchView } from "../../components/BranchFilter";
import { exportList, type ListColumn } from "../../components/DocumentSelection";
import { formatDateLabel, getThisMonthRange } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";

type Side = "sold" | "bought";

/**
 * Items a customer bought (plans/research/reports.md): pick a customer and a period, see each
 * item's quantity, sales and (for people who see costs) profit, returns taken off. For a
 * supplier, what the shop bought from them; a party that is both gets a switch.
 */
export function PartyItemsScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);
  const [party, setParty] = React.useState<PickedParty | null>(null);
  const [picked, setPicked] = React.useState<Side>("sold");
  const canBuy = useCan("purchases.view");
  const canSeeCosts = useCan("costs.view");
  const { branchId } = useBranchView();
  // A supplier's side is what we bought; a customer's what we sold; "both" chooses.
  const side: Side = !canBuy ? "sold" : party?.type === "supplier" ? "bought" : party?.type === "both" ? picked : "sold";
  const withProfit = side === "sold" && canSeeCosts;

  const itemsQuery: PartyItemsQuery | null = party && {
    partyId: party.id,
    side,
    dateStart: range.start,
    dateEnd: range.end,
    branchId,
  };
  const query = useQuery({
    queryKey: ["reports", "party-items", itemsQuery],
    queryFn: () => window.api.getPartyItems(itemsQuery!),
    enabled: !!itemsQuery,
  });
  // The item whose bills are open in the side drawer.
  const [openItem, setOpenItem] = React.useState<PartyItemRow | null>(null);
  const rows = query.data ?? [];
  const total = (get: (r: PartyItemRow) => number | null) => rows.reduce((s, r) => s + (get(r) ?? 0), 0);

  const columns: ListColumn<PartyItemRow>[] = [
    { header: t("reports:partyItems.item"), get: (r) => r.name },
    { header: t("reports:partyItems.units"), get: (r) => r.units },
    { header: t(side === "sold" ? "reports:partyItems.sold" : "reports:partyItems.paid"), get: (r) => r.amount, money: true },
    ...(withProfit
      ? [
          { header: t("reports:partyItems.cost"), get: (r: PartyItemRow) => r.cost ?? 0, money: true },
          { header: t("reports:partyItems.profit"), get: (r: PartyItemRow) => r.profit ?? 0, money: true },
        ]
      : []),
  ];

  return (
    <ReportShell
      title={t("reports:partyItems.title")}
      range={range}
      onRangeChange={setRange}
      query={party ? query : undefined}
      skeleton={{ cards: 0, columns: columns.length }}
      filters={
        <div className="w-72 max-md:w-52">
          <PartyPicker
            label={t("reports:partyItems.partyLabel")}
            hideLabel
            noneLabel={t("reports:partyItems.selectParty")}
            value={party}
            onChange={setParty}
          />
        </div>
      }
      toolbar={
        <>
          <BranchFilter />
          {party?.type === "both" && canBuy && (
            <ToggleGroup
              className="flex gap-2 print:hidden"
              label={t("reports:partyItems.sideLabel")}
              value={picked}
              onChange={setPicked}
              options={(["sold", "bought"] as const).map((v) => ({ value: v, label: t(`reports:partyItems.side.${v}`) }))}
            />
          )}
        </>
      }
      onExport={(format) => party && exportList(`items-${party.name}`, columns, rows, format)}
    >
      {!party ? (
        <EmptyState
          icon={Users}
          title={t("reports:partyItems.pickTitle")}
          description={t("reports:partyItems.pickDescription")}
        />
      ) : (
        <DataTable<PartyItemRow>
          rows={rows}
          getRowId={(r) => r.itemId}
          onRowClick={setOpenItem}
          totals={{
            label: t("common:total"),
            values: {
              amount: formatMoney(total((r) => r.amount)),
              ...(withProfit && { cost: formatMoney(total((r) => r.cost)), profit: formatMoney(total((r) => r.profit)) }),
            },
          }}
          emptyState={
            <EmptyState
              icon={ShoppingBag}
              title={t("reports:partyItems.emptyTitle", { name: party.name })}
              description={t("reports:partyItems.emptyDescription")}
            />
          }
          columns={[
            { key: "name", mobile: "title", header: columns[0]!.header, render: (r) => r.name },
            {
              key: "units",
              mobile: "labelled",
              header: columns[1]!.header,
              align: "end",
              render: (r) => <span className="tabular-nums">{r.units}</span>,
            },
            { key: "amount", mobile: "value", header: columns[2]!.header, align: "end", render: (r) => formatMoney(r.amount) },
            ...(withProfit
              ? [
                  {
                    key: "cost",
                    mobile: "labelled" as const,
                    header: t("reports:partyItems.cost"),
                    align: "end" as const,
                    render: (r: PartyItemRow) => formatMoney(r.cost ?? 0),
                  },
                  {
                    key: "profit",
                    mobile: "labelled" as const,
                    header: t("reports:partyItems.profit"),
                    align: "end" as const,
                    render: (r: PartyItemRow) => (
                      <span className={cn("tabular-nums", (r.profit ?? 0) < 0 && "text-danger-600")}>
                        {formatMoney(r.profit ?? 0)}
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}
      {itemsQuery && <ItemBills query={itemsQuery} item={openItem} partyName={party!.name} onClose={() => setOpenItem(null)} />}
    </ReportShell>
  );
}

/** The bills (and returns) behind one item row; a bill opens over the list, which stays for the next one. */
function ItemBills({
  query,
  item,
  partyName,
  onClose,
}: {
  query: PartyItemsQuery;
  item: PartyItemRow | null;
  partyName: string;
  onClose: () => void;
}) {
  const { t } = useTranslation(["reports", "common"]);
  const [bill, setBill] = React.useState<PartyItemBillRow | null>(null);
  const billsQuery = useQuery({
    queryKey: ["reports", "party-item-bills", query, item?.itemId],
    queryFn: () => window.api.getPartyItemBills({ ...query, itemId: item!.itemId }),
    enabled: !!item,
  });
  const isSale = (r: PartyItemBillRow) => r.kind === "sale" || r.kind === "saleReturn";

  return (
    <>
      <Drawer
        open={!!item}
        onOpenChange={(open) => !open && onClose()}
        title={item?.name ?? ""}
        bodyClassName="p-0"
        footer={
          item && (
            <div className="flex w-full justify-between gap-4 text-body font-semibold text-neutral-900">
              <span>{t("reports:partyItems.billsTotal", { count: item.units })}</span>
              <span className="tabular-nums">{formatMoney(item.amount)}</span>
            </div>
          )
        }
      >
        <p className="px-5 pt-4 text-caption text-neutral-500">
          {t(`reports:partyItems.billsWith.${query.side}`, {
            name: partyName,
            from: formatDateLabel(query.dateStart),
            to: formatDateLabel(query.dateEnd - 1),
          })}
        </p>
        <QueryView query={billsQuery} loading={<SkeletonList rows={4} className="p-5" />}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState
                compact
                icon={ReceiptText}
                title={t("reports:partyItems.noBills")}
                description={t("reports:partyItems.noBillsHint")}
              />
            ) : (
              <ul className="divide-y divide-neutral-100 px-3 py-2">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      disabled={!r.billId}
                      onClick={() => setBill(r)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-start enabled:hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
                    >
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-body font-medium text-neutral-900">
                          {[t(`reports:partyItems.kind.${r.kind}`), r.number].filter(Boolean).join(" ")}
                        </span>
                        <span className="text-caption text-neutral-500">
                          {formatDateLabel(r.date)} · {t("reports:partyItems.qty", { count: r.units })}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1">
                        <span className={cn("text-body tabular-nums", r.amount < 0 ? "text-danger-600" : "text-neutral-900")}>
                          {formatMoney(r.amount)}
                        </span>
                        {r.billId && <ChevronRight className="h-4 w-4 text-neutral-400 rtl:rotate-180" aria-hidden="true" />}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Drawer>
      <SaleDetailDrawer saleId={bill && isSale(bill) ? bill.billId : null} onClose={() => setBill(null)} />
      <PurchaseDetailDrawer purchaseId={bill && !isSale(bill) ? bill.billId : null} onClose={() => setBill(null)} />
    </>
  );
}
