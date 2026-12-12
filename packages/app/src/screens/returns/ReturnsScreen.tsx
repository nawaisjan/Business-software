import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FileX2, Receipt } from "lucide-react";
import {
  Button,
  Card,
  DataTable,
  EmptyState,
  Input,
  SkeletonList,
  SkeletonRows,
  cn,
  useDebouncedValue,
} from "@business-suite/ui";
import { formatMoney, toPaisa } from "@business-suite/types";
import { lineShare } from "@business-suite/core/client";
import type { ReturnableLine } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { ItemPicker } from "../../components/ItemPicker";
import { PartyPicker, type PickedParty } from "../../components/PartyPicker";
import { formatDateLabel } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";
import { findSaleByNumber } from "../../lib/bill-scan";
import { CameraScanButton } from "../../components/CameraScanner";
import { RefundPanel, ReturnNote, type SavedReturn } from "./RefundPanel";
import { RemakingReturnBanner, useRemadeFromId } from "./Remaking";
import { PackNote } from "../../lib/line-packs";
import { AmountInput, QtyInput, RemoveLineButton, ScreenHeader } from "./return-parts";

/**
 * Sale returns (plans/research/sale-returns.md): find the bill → choose what comes back and
 * in what condition → refund in cash or to the khata → credit note. `?sale=<id>` opens a
 * bill directly (from the Sale report); `?mode=no-bill` is the owner-only return without one.
 */
export function ReturnsScreen() {
  const [params, setParams] = useSearchParams();
  const canReturnWithoutBill = useCan("sales.returnWithoutReceipt");
  const [saved, setSaved] = React.useState<SavedReturn | null>(null);
  const saleId = params.get("sale");
  // Started from the register (`?from=pos`): finishing goes back there, and an exchange lands on its bill.
  const fromPos = params.get("from") === "pos";
  const keep: Record<string, string> = fromPos ? { from: "pos" } : {};
  const navigate = useNavigate();
  const startOver = () => {
    setSaved(null);
    setParams(keep);
  };

  if (saved)
    return <ReturnNote kind="sale" returnId={saved.id} onDone={fromPos ? () => navigate("/pos") : startOver} fromPos={fromPos} />;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <RemakingReturnBanner />
      {saleId ? (
        <ReturnAgainstSale saleId={saleId} onSaved={setSaved} onBack={startOver} />
      ) : params.get("mode") === "no-bill" && canReturnWithoutBill ? (
        <ReturnWithoutBill onSaved={setSaved} onBack={startOver} />
      ) : (
        <FindBill
          onPick={(id) => setParams({ ...keep, sale: id })}
          onWithoutBill={canReturnWithoutBill ? () => setParams({ ...keep, mode: "no-bill" }) : undefined}
        />
      )}
    </div>
  );
}

function FindBill({ onPick, onWithoutBill }: { onPick: (saleId: string) => void; onWithoutBill?: () => void }) {
  const { t } = useTranslation("returns");
  const [query, setQuery] = React.useState("");
  const search = useDebouncedValue(query.trim());
  const results = useQuery({
    queryKey: ["returns", "find", search],
    queryFn: () => window.api.findSalesForReturn(search),
  });

  /** The bill with exactly this number (its printed barcode); a sentence when it can't be returned. */
  async function openByNumber(code: string): Promise<boolean | string> {
    const sale = await findSaleByNumber(code);
    if (!sale) return t("find.noBill", { number: code.trim() });
    if (sale.voidedAt) return t("find.billVoided", { number: sale.invoiceNumber });
    onPick(sale.id);
    return true;
  }

  return (
    <>
      <ScreenHeader title={t("find.title")} subtitle={t("find.hint")} />
      <Card className="flex flex-col gap-4">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Input
              label={t("find.search")}
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              // A scanner gun types the bill's barcode and presses Enter: open that bill straight away.
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !query.trim()) return;
                e.preventDefault();
                void openByNumber(query).catch(() => undefined);
              }}
              placeholder={t("find.searchPlaceholder")}
            />
          </div>
          <CameraScanButton onCode={openByNumber} />
        </div>
        <QueryView query={results} loading={<SkeletonList rows={3} />} compact>
          {(sales) =>
            sales.length === 0 ? (
              <EmptyState
                compact
                icon={FileX2}
                title={search ? t("find.noResults", { query: search }) : t("find.noneYet")}
                description={t("find.hint")}
              />
            ) : (
              <ul className="flex flex-col divide-y divide-neutral-100">
                {sales.map((sale) => (
                  <li key={sale.id}>
                    <button
                      type="button"
                      disabled={!!sale.voidedAt}
                      onClick={() => onPick(sale.id)}
                      className="flex w-full items-center justify-between gap-4 px-2 py-3 text-start hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="flex flex-col">
                        <span className="text-body font-medium text-neutral-900">#{sale.invoiceNumber}</span>
                        <span className="text-caption text-neutral-500">
                          {sale.partyName ?? t("find.walkIn")} · {formatDateLabel(sale.date)}
                          {sale.voidedAt ? ` · ${t("find.voided")}` : ""}
                        </span>
                      </span>
                      <span className="text-body tabular-nums text-neutral-900">{formatMoney(sale.total)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </QueryView>
      </Card>
      {onWithoutBill && (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-dashed border-neutral-300 px-5 py-4">
          <span className="text-caption text-neutral-500">{t("find.withoutBillHint")}</span>
          <Button variant="outline" onClick={onWithoutBill}>
            {t("find.withoutBill")}
          </Button>
        </div>
      )}
    </>
  );
}

/** Quantity and condition chosen for one line. */
interface Choice {
  qty: number;
  restock: boolean;
}

function ReturnAgainstSale({
  saleId,
  onSaved,
  onBack,
}: {
  saleId: string;
  onSaved: (r: SavedReturn) => void;
  onBack: () => void;
}) {
  const remadeFromId = useRemadeFromId();
  const { t } = useTranslation("returns");
  const query = useQuery({ queryKey: ["returns", "sale", saleId], queryFn: () => window.api.getReturnableSale(saleId) });
  const [choices, setChoices] = React.useState<Record<string, Choice>>({});
  const choiceOf = (id: string): Choice => choices[id] ?? { qty: 0, restock: true };
  const setChoice = (id: string, patch: Partial<Choice>) => setChoices((c) => ({ ...c, [id]: { ...choiceOf(id), ...patch } }));

  /** What a line refunds for the chosen quantity — the same rule core applies. */
  const refundFor = (line: ReturnableLine, qty: number) =>
    qty > 0
      ? lineShare({
          lineAmount: line.billAmount,
          lineQty: line.soldQty,
          returnedQty: line.returnedQty,
          returnedAmount: line.refundedAmount,
          qty,
        })
      : 0;

  return (
    <QueryView query={query} loading={<SkeletonRows rows={4} columns={5} />}>
      {(sale) =>
        !sale ? (
          <EmptyState
            icon={FileX2}
            title={t("find.notFound")}
            description={t("find.hint")}
            action={<Button onClick={onBack}>{t("form.back")}</Button>}
          />
        ) : (
          <>
            <ScreenHeader
              title={t("form.titleForSale", { number: sale.invoiceNumber })}
              subtitle={`${sale.partyName ?? t("form.walkIn")} · ${formatDateLabel(sale.date)} · ${formatMoney(sale.total)}`}
              onBack={onBack}
              backLabel={t("form.back")}
            />
            {sale.lines.every((l) => l.remainingQty === 0) ? (
              <EmptyState
                icon={Receipt}
                title={t("form.nothingLeft")}
                description={t("find.hint")}
                action={<Button onClick={onBack}>{t("form.back")}</Button>}
              />
            ) : (
              <RefundPanel
                kind="sale"
                total={sale.lines.reduce((sum, l) => sum + refundFor(l, choiceOf(l.saleItemId).qty), 0)}
                party={sale.partyId ? { id: sale.partyId, name: sale.partyName ?? "" } : null}
                cashCap={sale.cashRefundCap}
                onSaved={onSaved}
                submit={(refundMethod, reason) =>
                  window.api.createSaleReturn({
                    saleId: sale.saleId,
                    date: Date.now(),
                    refundMethod,
                    reason: reason || undefined,
                    remadeFromId,
                    lines: sale.lines
                      .filter((l) => choiceOf(l.saleItemId).qty > 0)
                      .map((l) => ({ saleItemId: l.saleItemId, ...choiceOf(l.saleItemId) })),
                  })
                }
              >
                <DataTable<ReturnableLine>
                  className="shadow-none ring-0"
                  rows={sale.lines}
                  getRowId={(l) => l.saleItemId}
                  columns={[
                    {
                      key: "item",
                      header: t("form.item"),
                      render: (l) => (
                        <>
                          {l.itemName}
                          <PackNote qty={l.soldQty} unitName={l.unitName} unitFactor={l.unitFactor} kind="sold" />
                        </>
                      ),
                    },
                    { key: "sold", header: t("form.sold"), align: "end", render: (l) => l.soldQty },
                    { key: "returned", header: t("form.returned"), align: "end", render: (l) => l.returnedQty || "—" },
                    {
                      key: "qty",
                      header: t("form.returnQty"),
                      align: "end",
                      render: (l) => (
                        <QtyInput
                          value={choiceOf(l.saleItemId).qty}
                          max={l.remainingQty}
                          onChange={(qty) => setChoice(l.saleItemId, { qty })}
                          label={t("form.qtyFor", { name: l.itemName })}
                        />
                      ),
                    },
                    {
                      key: "condition",
                      header: t("form.condition"),
                      render: (l) => (
                        <ConditionToggle
                          restock={choiceOf(l.saleItemId).restock}
                          onChange={(restock) => setChoice(l.saleItemId, { restock })}
                          label={t("form.conditionFor", { name: l.itemName })}
                        />
                      ),
                    },
                    {
                      key: "refund",
                      header: t("form.refund"),
                      align: "end",
                      render: (l) => formatMoney(refundFor(l, choiceOf(l.saleItemId).qty)),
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
  unitRefund: number; // rupees
  restock: boolean;
}

function ReturnWithoutBill({ onSaved, onBack }: { onSaved: (r: SavedReturn) => void; onBack: () => void }) {
  const remadeFromId = useRemadeFromId();
  const { t } = useTranslation("returns");
  const [lines, setLines] = React.useState<NoBillLine[]>([]);
  const [party, setParty] = React.useState<PickedParty | null>(null);
  const update = (itemId: string, patch: Partial<NoBillLine>) =>
    setLines((ls) => ls.map((l) => (l.itemId === itemId ? { ...l, ...patch } : l)));

  return (
    <>
      <ScreenHeader
        title={t("form.titleNoBill")}
        subtitle={t("find.withoutBillHint")}
        onBack={onBack}
        backLabel={t("form.back")}
      />
      <RefundPanel
        kind="sale"
        total={lines.reduce((sum, l) => sum + toPaisa(l.qty * l.unitRefund), 0)}
        party={party}
        cashCap={null}
        onSaved={onSaved}
        submit={(refundMethod, reason) =>
          window.api.createSaleReturn({
            partyId: party?.id ?? null,
            date: Date.now(),
            refundMethod,
            reason: reason || undefined,
            remadeFromId,
            lines: lines
              .filter((l) => l.qty > 0)
              .map(({ itemId, qty, unitRefund, restock }) => ({ itemId, qty, unitRefund, restock })),
          })
        }
      >
        <PartyPicker label={t("refund.customer")} noneLabel={t("form.walkIn")} value={party} onChange={setParty} />
        <ItemPicker
          placeholder={t("form.addItem")}
          onSelect={(item) =>
            setLines((ls) =>
              ls.some((l) => l.itemId === item.id)
                ? ls
                : [...ls, { itemId: item.id, name: item.name, qty: 1, unitRefund: item.salePrice, restock: true }],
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
                key: "price",
                header: t("form.price"),
                align: "end",
                render: (l) => (
                  <AmountInput
                    value={l.unitRefund}
                    onChange={(unitRefund) => update(l.itemId, { unitRefund })}
                    label={t("form.priceFor", { name: l.name })}
                  />
                ),
              },
              {
                key: "condition",
                header: t("form.condition"),
                render: (l) => (
                  <ConditionToggle
                    restock={l.restock}
                    onChange={(restock) => update(l.itemId, { restock })}
                    label={t("form.conditionFor", { name: l.name })}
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

/** Back on the shelf (restock) or damaged (stock doesn't come back). */
function ConditionToggle({
  restock,
  onChange,
  label,
}: {
  restock: boolean;
  onChange: (restock: boolean) => void;
  label: string;
}) {
  const { t } = useTranslation("returns");
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-neutral-100 p-0.5">
      {([true, false] as const).map((value) => (
        <button
          key={String(value)}
          type="button"
          role="radio"
          aria-checked={restock === value}
          onClick={() => onChange(value)}
          className={cn(
            "rounded-full px-3 text-caption",
            restock === value
              ? value
                ? "bg-white text-neutral-900 shadow-card"
                : "bg-white text-danger-600 shadow-card"
              : "text-neutral-500",
          )}
          style={{ minHeight: "2rem" }}
        >
          {value ? t("form.restock") : t("form.damaged")}
        </button>
      ))}
    </div>
  );
}
