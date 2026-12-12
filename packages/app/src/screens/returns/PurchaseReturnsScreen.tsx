import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { FileX2, PackageCheck } from "lucide-react";
import { Button, Card, DataTable, EmptyState, Input, SkeletonList, SkeletonRows, useDebouncedValue } from "@business-suite/ui";
import { formatMoney, toPaisa } from "@business-suite/types";
import { lineShare } from "@business-suite/core/client";
import type { ReturnablePurchaseLine } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { ItemPicker } from "../../components/ItemPicker";
import { PartyPicker, type PickedParty } from "../../components/PartyPicker";
import { formatDateLabel } from "../../lib/date-range";
import { RefundPanel, ReturnNote, type SavedReturn } from "./RefundPanel";
import { RemakingReturnBanner, useRemadeFromId } from "./Remaking";
import { PackNote } from "../../lib/line-packs";
import { useCan } from "../../lib/use-can";
import { AmountInput, QtyInput, RemoveLineButton, ScreenHeader } from "./return-parts";

/**
 * Return to supplier (debit note; plans/research/purchase-returns.md): find the purchase →
 * choose what goes back → cash back or off the supplier's khata → debit note.
 * `?purchase=<id>` opens one directly; `?mode=no-bill` returns without the purchase.
 */
export function PurchaseReturnsScreen() {
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = React.useState<SavedReturn | null>(null);
  const purchaseId = params.get("purchase");
  const startOver = () => {
    setSaved(null);
    setParams({});
  };

  if (saved) return <ReturnNote kind="purchase" returnId={saved.id} onDone={startOver} />;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <RemakingReturnBanner />
      {purchaseId ? (
        <ReturnAgainstPurchase purchaseId={purchaseId} onSaved={setSaved} onBack={startOver} />
      ) : params.get("mode") === "no-bill" ? (
        <ReturnWithoutPurchase onSaved={setSaved} onBack={startOver} />
      ) : (
        <FindPurchase onPick={(id) => setParams({ purchase: id })} onWithoutBill={() => setParams({ mode: "no-bill" })} />
      )}
    </div>
  );
}

function FindPurchase({ onPick, onWithoutBill }: { onPick: (id: string) => void; onWithoutBill: () => void }) {
  const { t } = useTranslation("returns");
  const [query, setQuery] = React.useState("");
  const search = useDebouncedValue(query.trim());
  const results = useQuery({
    queryKey: ["purchase-returns", "find", search],
    queryFn: () => window.api.findPurchasesForReturn(search),
  });

  return (
    <>
      <ScreenHeader title={t("purchaseFind.title")} subtitle={t("purchaseFind.hint")} />
      <Card className="flex flex-col gap-4">
        <Input
          label={t("purchaseFind.search")}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("purchaseFind.searchPlaceholder")}
        />
        <QueryView query={results} loading={<SkeletonList rows={3} />} compact>
          {(purchases) =>
            purchases.length === 0 ? (
              <EmptyState
                compact
                icon={FileX2}
                title={search ? t("find.noResults", { query: search }) : t("find.noneYet")}
                description={t("purchaseFind.hint")}
              />
            ) : (
              <ul className="flex flex-col divide-y divide-neutral-100">
                {purchases.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => onPick(p.id)}
                      className="flex w-full items-center justify-between gap-4 px-2 py-3 text-start hover:bg-neutral-50"
                    >
                      <span className="flex flex-col">
                        <span className="text-body font-medium text-neutral-900">
                          {p.billNumber ? `#${p.billNumber}` : t("purchaseFind.noBillNumber")}
                        </span>
                        <span className="text-caption text-neutral-500">
                          {p.partyName ?? t("purchaseFind.cashPurchase")} · {formatDateLabel(p.date)}
                        </span>
                      </span>
                      <span className="text-body tabular-nums text-neutral-900">{formatMoney(p.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Card>
      <div className="flex items-center justify-between gap-4 rounded-lg border border-dashed border-neutral-300 px-5 py-4">
        <span className="text-caption text-neutral-500">{t("purchaseFind.withoutBillHint")}</span>
        <Button variant="outline" onClick={onWithoutBill}>
          {t("purchaseFind.withoutBill")}
        </Button>
      </div>
    </>
  );
}

function ReturnAgainstPurchase({
  purchaseId,
  onSaved,
  onBack,
}: {
  purchaseId: string;
  onSaved: (r: SavedReturn) => void;
  onBack: () => void;
}) {
  const remadeFromId = useRemadeFromId();
  // Cash back from the supplier is money in: without purchases.pay (Stock Keeper) it goes off their khata.
  const canPay = useCan("purchases.pay");
  const { t } = useTranslation("returns");
  const query = useQuery({
    queryKey: ["purchase-returns", "purchase", purchaseId],
    queryFn: () => window.api.getReturnablePurchase(purchaseId),
  });
  const [qty, setQty] = React.useState<Record<string, number>>({});
  const qtyOf = (id: string) => qty[id] ?? 0;
  /** What a line is worth for the chosen quantity — the same rule core applies. */
  const amountFor = (l: ReturnablePurchaseLine, n: number) =>
    n > 0
      ? lineShare({
          lineAmount: l.lineTotal,
          lineQty: l.boughtQty,
          returnedQty: l.returnedQty,
          returnedAmount: l.returnedAmount,
          qty: n,
        })
      : 0;

  return (
    <QueryView query={query} loading={<SkeletonRows rows={4} columns={5} />}>
      {(purchase) =>
        !purchase ? (
          <EmptyState
            icon={FileX2}
            title={t("find.notFound")}
            description={t("purchaseFind.hint")}
            action={<Button onClick={onBack}>{t("form.back")}</Button>}
          />
        ) : (
          <>
            <ScreenHeader
              title={t("purchaseForm.titleForPurchase", {
                label: purchase.billNumber ? `#${purchase.billNumber}` : formatDateLabel(purchase.date),
              })}
              subtitle={`${purchase.partyName ?? t("purchaseFind.cashPurchase")} · ${formatDateLabel(purchase.date)} · ${formatMoney(purchase.total)}`}
              onBack={onBack}
              backLabel={t("form.back")}
            />
            {purchase.lines.every((l) => l.remainingQty === 0) ? (
              <EmptyState
                icon={PackageCheck}
                title={t("form.nothingLeft")}
                description={t("purchaseFind.hint")}
                action={<Button onClick={onBack}>{t("form.back")}</Button>}
              />
            ) : (
              <RefundPanel
                kind="purchase"
                total={purchase.lines.reduce((sum, l) => sum + amountFor(l, qtyOf(l.purchaseItemId)), 0)}
                party={purchase.partyId ? { id: purchase.partyId, name: purchase.partyName ?? "" } : null}
                cashCap={canPay ? purchase.cashRefundCap : 0}
                onSaved={onSaved}
                submit={(refundMethod, reason) =>
                  refundMethod === "exchange"
                    ? Promise.reject(new Error("Exchange credit is for customers only."))
                    : window.api.createPurchaseReturn({
                        purchaseId: purchase.purchaseId,
                        date: Date.now(),
                        refundMethod,
                        reason: reason || undefined,
                        remadeFromId,
                        lines: purchase.lines
                          .filter((l) => qtyOf(l.purchaseItemId) > 0)
                          .map((l) => ({ purchaseItemId: l.purchaseItemId, qty: qtyOf(l.purchaseItemId) })),
                      })
                }
              >
                <DataTable<ReturnablePurchaseLine>
                  className="shadow-none ring-0"
                  rows={purchase.lines}
                  getRowId={(l) => l.purchaseItemId}
                  columns={[
                    {
                      key: "item",
                      header: t("form.item"),
                      render: (l) => (
                        <>
                          {l.itemName}
                          <PackNote qty={l.boughtQty} unitName={l.unitName} unitFactor={l.unitFactor} kind="bought" />
                        </>
                      ),
                    },
                    { key: "bought", header: t("purchaseForm.bought"), align: "end", render: (l) => l.boughtQty },
                    { key: "returned", header: t("form.returned"), align: "end", render: (l) => l.returnedQty || "—" },
                    {
                      key: "qty",
                      header: t("form.returnQty"),
                      align: "end",
                      render: (l) => (
                        <QtyInput
                          value={qtyOf(l.purchaseItemId)}
                          max={l.remainingQty}
                          onChange={(n) => setQty((q) => ({ ...q, [l.purchaseItemId]: n }))}
                          label={t("form.qtyFor", { name: l.itemName })}
                        />
                      ),
                    },
                    {
                      key: "amount",
                      header: t("purchaseForm.amount"),
                      align: "end",
                      render: (l) => formatMoney(amountFor(l, qtyOf(l.purchaseItemId))),
                    },
                  ]}
                />
              </RefundPanel>
            )}
          </>
        )
      }
    </QueryView>
  );
}

interface NoBillLine {
  itemId: string;
  name: string;
  qty: number;
  unitCost: number; // rupees
}

function ReturnWithoutPurchase({ onSaved, onBack }: { onSaved: (r: SavedReturn) => void; onBack: () => void }) {
  const remadeFromId = useRemadeFromId();
  // Cash back from the supplier is money in: without purchases.pay (Stock Keeper) it goes off their khata.
  const canPay = useCan("purchases.pay");
  const { t } = useTranslation("returns");
  const [lines, setLines] = React.useState<NoBillLine[]>([]);
  const [supplier, setSupplier] = React.useState<PickedParty | null>(null);
  const update = (itemId: string, patch: Partial<NoBillLine>) =>
    setLines((ls) => ls.map((l) => (l.itemId === itemId ? { ...l, ...patch } : l)));

  return (
    <>
      <ScreenHeader
        title={t("purchaseForm.titleNoBill")}
        subtitle={t("purchaseFind.withoutBillHint")}
        onBack={onBack}
        backLabel={t("form.back")}
      />
      <RefundPanel
        kind="purchase"
        total={lines.reduce((sum, l) => sum + toPaisa(l.qty * l.unitCost), 0)}
        party={supplier}
        cashCap={canPay ? null : 0}
        onSaved={onSaved}
        submit={(refundMethod, reason) =>
          refundMethod === "exchange"
            ? Promise.reject(new Error("Exchange credit is for customers only."))
            : window.api.createPurchaseReturn({
                partyId: supplier?.id ?? null,
                date: Date.now(),
                refundMethod,
                reason: reason || undefined,
                remadeFromId,
                lines: lines.filter((l) => l.qty > 0).map(({ itemId, qty, unitCost }) => ({ itemId, qty, unitCost })),
              })
        }
      >
        <PartyPicker
          label={t("purchaseForm.supplier")}
          noneLabel={t("purchaseFind.cashPurchase")}
          value={supplier}
          onChange={setSupplier}
        />
        <ItemPicker
          goodsOnly
          placeholder={t("form.addItem")}
          onSelect={(item) =>
            setLines((ls) =>
              ls.some((l) => l.itemId === item.id)
                ? ls
                : [...ls, { itemId: item.id, name: item.name, qty: 1, unitCost: item.purchasePrice }],
            )
          }
        />
        {lines.length === 0 ? (
          <p className="text-caption text-neutral-500">{t("form.noLines")}</p>
        ) : (
          <DataTable<NoBillLine>
            className="shadow-none ring-0"
            rows={lines}
            getRowId={(l) => l.itemId}
            columns={[
              { key: "item", header: t("form.item"), render: (l) => l.name },
              {
                key: "qty",
                header: t("form.returnQty"),
                align: "end",
                render: (l) => (
                  <QtyInput
                    value={l.qty}
                    max={9999}
                    onChange={(qty) => update(l.itemId, { qty })}
                    label={t("form.qtyFor", { name: l.name })}
                  />
                ),
              },
              {
                key: "cost",
                header: t("purchaseForm.cost"),
                align: "end",
                render: (l) => (
                  <AmountInput
                    value={l.unitCost}
                    onChange={(unitCost) => update(l.itemId, { unitCost })}
                    label={t("purchaseForm.costFor", { name: l.name })}
                  />
                ),
              },
              {
                key: "remove",
                header: "",
                align: "end",
                render: (l) => (
                  <RemoveLineButton
                    onClick={() => setLines((ls) => ls.filter((x) => x.itemId !== l.itemId))}
                    label={t("form.removeLine", { name: l.name })}
                  />
                ),
              },
            ]}
          />
        )}
      </RefundPanel>
    </>
  );
}
