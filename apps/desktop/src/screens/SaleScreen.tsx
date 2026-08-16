import * as React from "react";
import { useLocation } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Trash2, ChevronDown, ChevronUp, MessageCircle } from "lucide-react";
import { Button, Input, Card, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { calculateInvoiceTotals, type CreateSaleInput } from "@business-suite/core/client";
import { ItemPicker, type PickedItem } from "../components/ItemPicker";
import { PartyPicker, type PickedParty } from "../components/PartyPicker";
import { InvoiceScreen } from "../components/InvoiceScreen";
import type { InvoiceViewProps } from "../components/InvoiceView";
import { useHotkey } from "../lib/use-hotkey";

export interface LineItem {
  rowId: string;
  itemId: string;
  name: string;
  qty: number; // always in the item's base (primary) unit — what's sent to the backend
  displayQty: number; // what's shown in the input, in enteredUnit
  unitPrice: number; // rupees, per base unit
  unitId: string | null;
  unitName: string | null;
  secondaryUnitId: string | null;
  secondaryUnitName: string | null;
  unitConversionFactor: number | null;
  enteredUnit: "primary" | "secondary";
}

/** Carried via router state when re-creating a voided sale's corrected replacement
 * (Sale Report's "Edit" action) — everything except the fresh rowId, assigned on arrival. */
export interface SalePrefill {
  party: PickedParty | null;
  lines: Omit<LineItem, "rowId">[];
}

export function SaleScreen() {
  const { t } = useTranslation(["sales", "common"]);
  const walkInLabel = t("common:walkInCustomer");
  const queryClient = useQueryClient();
  const location = useLocation();
  const prefill = (location.state as { prefill?: SalePrefill } | null)?.prefill;
  const [party, setParty] = React.useState<PickedParty | null>(prefill?.party ?? null);
  const [lines, setLines] = React.useState<LineItem[]>(
    () => prefill?.lines.map((l) => ({ ...l, rowId: crypto.randomUUID() })) ?? [],
  );
  const [itemsError, setItemsError] = React.useState<string | null>(null);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [discountPercent, setDiscountPercent] = React.useState<number | undefined>(undefined);
  const [taxPercent, setTaxPercent] = React.useState<number | undefined>(undefined);
  const [notes, setNotes] = React.useState("");
  const [receivedNow, setReceivedNow] = React.useState(true);
  const [invoice, setInvoice] = React.useState<InvoiceViewProps | null>(null);

  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });

  const totals = calculateInvoiceTotals(
    lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })),
    { percent: discountPercent },
    { percent: taxPercent },
  );

  const saveMutation = useMutation({
    mutationFn: (input: CreateSaleInput & { amountReceived?: number }) => window.api.createSale(input),
    onSuccess: (sale) => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setInvoice({
        businessName: onboardingStatus?.business.name ?? "",
        invoiceNumber: sale.invoiceNumber,
        date: sale.date,
        partyName: party?.name,
        partyPhone: party?.phone,
        partyAddress: party?.address,
        lines: lines.map((l) => ({ name: l.name, qty: l.qty, unitPrice: l.unitPrice })),
        subtotal: sale.subtotal,
        discountAmount: sale.discount,
        taxAmount: sale.tax,
        total: sale.total,
        notes: notes || undefined,
      });
      setLines([]);
      setParty(null);
      setDiscountPercent(undefined);
      setTaxPercent(undefined);
      setNotes("");
    },
  });

  function finishInvoice() {
    setInvoice(null);
  }

  function addLine(item: PickedItem) {
    setItemsError(null);
    setLines((prev) => [
      ...prev,
      {
        rowId: crypto.randomUUID(),
        itemId: item.id,
        name: item.name,
        qty: 1,
        displayQty: 1,
        unitPrice: item.salePrice,
        unitId: item.unitId,
        unitName: item.unitName,
        secondaryUnitId: item.secondaryUnitId,
        secondaryUnitName: item.secondaryUnitName,
        unitConversionFactor: item.unitConversionFactor,
        enteredUnit: "primary",
      },
    ]);
  }

  function updateLine(rowId: string, patch: Partial<LineItem>) {
    setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, ...patch } : l)));
  }

  /** Qty always travels to the backend in the item's base unit — this converts the
   * user-entered value (which may be in the secondary unit) before it reaches `qty`. */
  function updateLineQtyInput(rowId: string, displayQty: number) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.rowId !== rowId) return l;
        const factor = l.enteredUnit === "secondary" ? (l.unitConversionFactor ?? 1) : 1;
        return { ...l, displayQty, qty: displayQty * factor };
      }),
    );
  }

  function toggleLineUnit(rowId: string, unit: "primary" | "secondary") {
    setLines((prev) =>
      prev.map((l) => {
        if (l.rowId !== rowId || l.enteredUnit === unit) return l;
        const factor = unit === "secondary" ? (l.unitConversionFactor ?? 1) : 1;
        const displayQty = factor > 0 ? l.qty / factor : l.qty;
        return { ...l, enteredUnit: unit, displayQty };
      }),
    );
  }

  function removeLine(rowId: string) {
    setLines((prev) => prev.filter((l) => l.rowId !== rowId));
  }

  function buildSaleInput(): CreateSaleInput & { amountReceived?: number } {
    return {
      partyId: party?.id ?? null,
      date: Date.now(),
      items: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice })),
      discountPercent,
      taxPercent,
      notes: notes || undefined,
      paymentMode: "cash",
      amountReceived: receivedNow ? totals.total : 0,
      channel: "invoice",
    };
  }

  function handleSave() {
    if (lines.length === 0) {
      setItemsError(t("sales:addItemBeforeSaving"));
      return;
    }
    saveMutation.mutate(buildSaleInput());
  }

  const notShowingInvoice = !invoice;
  useHotkey("F8", () => setMoreOpen((v) => !v), { enabled: notShowingInvoice });
  useHotkey("F9", handleSave, { enabled: notShowingInvoice && !saveMutation.isPending });

  async function handleWhatsAppShare() {
    if (lines.length === 0) {
      setItemsError(t("sales:addItemBeforeSharing"));
      return;
    }
    const itemLines = lines.map((l) => `${l.name} x${l.qty} — ${formatMoney(l.qty * l.unitPrice * 100)}`);
    const message = [
      t("sales:whatsappInvoiceFor", { name: party?.name ?? walkInLabel }),
      ...itemLines,
      t("sales:whatsappTotal", { amount: formatMoney(totals.total * 100) }),
    ].join("\n");
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
    await window.api.openExternal(url);
  }

  if (invoice) {
    return <InvoiceScreen invoice={invoice} onDone={finishInvoice} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">{t("sales:title")}</h1>

      <Card className="flex flex-col gap-4">
        <PartyPicker label={t("sales:customer")} noneLabel={walkInLabel} value={party} onChange={setParty} />

        <div className="flex flex-col gap-2">
          {lines.map((line) => (
            <div key={line.rowId} className="flex items-center gap-3 rounded border border-neutral-200 p-3">
              <span className="flex-1 text-body text-neutral-900">{line.name}</span>
              <Input
                type="number"
                min={1}
                value={line.displayQty}
                onChange={(e) => updateLineQtyInput(line.rowId, Number(e.target.value) || 1)}
                className="w-20"
                aria-label={t("sales:quantityFor", { name: line.name })}
              />
              {line.secondaryUnitId && line.unitConversionFactor && (
                <div className="flex overflow-hidden rounded border border-neutral-300 text-caption">
                  <button
                    type="button"
                    onClick={() => toggleLineUnit(line.rowId, "primary")}
                    className={cn(
                      "px-2 py-1",
                      line.enteredUnit === "primary" ? "bg-accent-100 text-accent-800" : "bg-white text-neutral-600",
                    )}
                  >
                    {line.unitName}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleLineUnit(line.rowId, "secondary")}
                    className={cn(
                      "border-s border-neutral-300 px-2 py-1",
                      line.enteredUnit === "secondary" ? "bg-accent-100 text-accent-800" : "bg-white text-neutral-600",
                    )}
                  >
                    {line.secondaryUnitName}
                  </button>
                </div>
              )}
              <Input
                type="number"
                min={0}
                step="0.01"
                value={line.unitPrice}
                onChange={(e) => updateLine(line.rowId, { unitPrice: Number(e.target.value) || 0 })}
                className="w-28"
                aria-label={t("sales:unitPriceFor", { name: line.name })}
              />
              <span className="w-28 text-end text-body font-medium text-neutral-900">
                {formatMoney(line.qty * line.unitPrice * 100)}
              </span>
              <Button variant="ghost" size="icon" aria-label={t("sales:removeItem", { name: line.name })} onClick={() => removeLine(line.rowId)}>
                <Trash2 className="h-4 w-4 text-danger-500" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <ItemPicker onSelect={addLine} />
          {itemsError && (
            <p role="alert" aria-live="polite" className="text-caption text-danger-600">
              {itemsError}
            </p>
          )}
        </div>

        <button
          type="button"
          className="flex items-center gap-1 self-start text-body text-accent-600 hover:text-accent-700"
          onClick={() => setMoreOpen((v) => !v)}
        >
          {t("sales:moreOptions")} <span className="text-caption opacity-75">[F8]</span>
          {moreOpen ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
        </button>

        {moreOpen && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label={t("sales:discountPercent")}
              type="number"
              min={0}
              max={100}
              value={discountPercent ?? ""}
              onChange={(e) => setDiscountPercent(e.target.value === "" ? undefined : Number(e.target.value))}
            />
            <Input
              label={t("sales:taxPercent")}
              type="number"
              min={0}
              max={100}
              value={taxPercent ?? ""}
              onChange={(e) => setTaxPercent(e.target.value === "" ? undefined : Number(e.target.value))}
            />
            <Input label={t("common:notes")} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        )}

        <div className="flex flex-col items-end gap-1 border-t border-neutral-200 pt-4">
          <div className="flex w-full max-w-xs justify-between text-body text-neutral-500">
            <span>{t("common:subtotal")}</span>
            <span>{formatMoney(totals.subtotal * 100)}</span>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex w-full max-w-xs justify-between text-body text-neutral-500">
              <span>{t("common:discount")}</span>
              <span>-{formatMoney(totals.discountAmount * 100)}</span>
            </div>
          )}
          {totals.taxAmount > 0 && (
            <div className="flex w-full max-w-xs justify-between text-body text-neutral-500">
              <span>{t("common:tax")}</span>
              <span>{formatMoney(totals.taxAmount * 100)}</span>
            </div>
          )}
          <div className="flex w-full max-w-xs justify-between text-headline text-neutral-900">
            <span>{t("common:total")}</span>
            <span>{formatMoney(totals.total * 100)}</span>
          </div>
        </div>

        <label className="flex items-center gap-2 text-body text-neutral-700">
          <input
            type="checkbox"
            checked={receivedNow}
            onChange={(e) => setReceivedNow(e.target.checked)}
            className="h-4 w-4"
          />
          {t("sales:paymentReceivedNow")}
        </label>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={handleWhatsAppShare}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            {t("sales:whatsappShare")}
          </Button>
          <Button onClick={handleSave} isLoading={saveMutation.isPending}>
            {t("sales:saveSale")} <span className="text-caption opacity-75">[F9]</span>
          </Button>
        </div>
      </Card>
    </div>
  );
}
