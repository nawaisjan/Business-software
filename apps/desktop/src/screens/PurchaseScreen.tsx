import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button, Input, Card, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { calculateInvoiceTotals, type CreatePurchaseInput } from "@business-suite/core/client";
import { ItemPicker, type PickedItem } from "../components/ItemPicker";
import { PartyPicker, type PickedParty } from "../components/PartyPicker";

interface LineItem {
  rowId: string;
  itemId: string;
  name: string;
  qty: number; // always in the item's base (primary) unit — what's sent to the backend
  displayQty: number; // what's shown in the input, in enteredUnit
  unitCost: number; // rupees, per base unit
  unitId: string | null;
  unitName: string | null;
  secondaryUnitId: string | null;
  secondaryUnitName: string | null;
  unitConversionFactor: number | null;
  enteredUnit: "primary" | "secondary";
}

export function PurchaseScreen() {
  const { t } = useTranslation(["purchases", "common"]);
  const NO_SUPPLIER_LABEL = t("purchases:cashPurchase");
  const queryClient = useQueryClient();
  const [party, setParty] = React.useState<PickedParty | null>(null);
  const [billNumber, setBillNumber] = React.useState("");
  const [lines, setLines] = React.useState<LineItem[]>([]);
  const [itemsError, setItemsError] = React.useState<string | null>(null);
  const [paidNow, setPaidNow] = React.useState(true);

  const totals = calculateInvoiceTotals(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitCost })));

  const saveMutation = useMutation({
    mutationFn: (input: CreatePurchaseInput & { amountPaid?: number }) => window.api.createPurchase(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setLines([]);
      setParty(null);
      setBillNumber("");
    },
  });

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
        unitCost: item.purchasePrice,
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

  function handleSave() {
    if (lines.length === 0) {
      setItemsError(t("purchases:addItemBeforeSaving"));
      return;
    }
    const input: CreatePurchaseInput & { amountPaid?: number } = {
      partyId: party?.id ?? null,
      billNumber: billNumber || undefined,
      date: Date.now(),
      items: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitCost: l.unitCost })),
      amountPaid: paidNow ? totals.total : 0,
    };
    saveMutation.mutate(input);
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">{t("purchases:title")}</h1>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-4">
          <PartyPicker label={t("purchases:supplier")} noneLabel={NO_SUPPLIER_LABEL} value={party} onChange={setParty} />
          <Input
            label={t("purchases:billNumber")}
            value={billNumber}
            onChange={(e) => setBillNumber(e.target.value)}
            className="max-w-xs"
          />
        </div>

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
                aria-label={t("purchases:quantityFor", { name: line.name })}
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
                value={line.unitCost}
                onChange={(e) => updateLine(line.rowId, { unitCost: Number(e.target.value) || 0 })}
                className="w-28"
                aria-label={t("purchases:unitCostFor", { name: line.name })}
              />
              <span className="w-28 text-end text-body font-medium text-neutral-900">
                {formatMoney(line.qty * line.unitCost * 100)}
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label={t("purchases:removeItem", { name: line.name })}
                onClick={() => removeLine(line.rowId)}
              >
                <Trash2 className="h-4 w-4 text-danger-500" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <ItemPicker onSelect={addLine} placeholder={t("purchases:searchItemPlaceholder")} />
          {itemsError && (
            <p role="alert" aria-live="polite" className="text-caption text-danger-600">
              {itemsError}
            </p>
          )}
        </div>

        <div className="flex flex-col items-end gap-1 border-t border-neutral-200 pt-4">
          <div className="flex w-full max-w-xs justify-between text-headline text-neutral-900">
            <span>{t("common:total")}</span>
            <span>{formatMoney(totals.total * 100)}</span>
          </div>
        </div>

        <label className="flex items-center gap-2 text-body text-neutral-700">
          <input
            type="checkbox"
            checked={paidNow}
            onChange={(e) => setPaidNow(e.target.checked)}
            className="h-4 w-4"
          />
          {t("purchases:paidSupplierNow")}
        </label>

        <div className="flex justify-end">
          <Button onClick={handleSave} isLoading={saveMutation.isPending}>
            {t("purchases:savePurchase")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
