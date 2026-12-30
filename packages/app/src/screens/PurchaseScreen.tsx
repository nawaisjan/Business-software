import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { Undo2 } from "lucide-react";
import { Button, Checkbox, Input, Card, useToast } from "@business-suite/ui";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";
import { calculateInvoiceTotals, pricedPerPack, type CreatePurchaseInput } from "@business-suite/core/client";
import { BillLines } from "../components/BillLines";
import { PhoneSaveBar } from "../components/PhoneActionBar";
import { ItemPicker, type PickedItem } from "../components/ItemPicker";
import { PartyPicker, type PickedParty } from "../components/PartyPicker";
import { ipcErrorMessage } from "../lib/errors";
import { invalidateBusinessData } from "../lib/invalidate";
import { AccountPicker, WarehousePicker } from "../components/BillPickers";
import { useDraftState, useDraftStore } from "../lib/draft-store";
import { useCan } from "../lib/use-can";
import { newPurchaseLine, type PurchaseLine, type PurchasePrefill } from "../lib/purchase-draft";
import { factorOf, withDisplayQty, withPack, withUnit } from "../lib/line-packs";
import { useBillTax } from "../lib/tax";
import { DiscountInput } from "../components/DiscountInput";
import { NO_DISCOUNT, discountForSave, discountForTotals, type BillDiscountValue } from "../lib/bill-discount";
import { BILL_PAGE, BillSummary, BillTotals } from "../components/BillTotals";
import { ToggleGroup } from "../components/ToggleGroup";
import {
  BillChargesField,
  BillDateField,
  NO_CHARGES,
  type BillChargesValue,
  BillMeta,
  BillMetaRow,
  MoreOptions,
  billDateTimestamp,
} from "../components/BillFields";
import { useHotkey } from "../lib/use-hotkey";
import { useFeature } from "../lib/features";
import { BatchFields } from "../components/BatchFields";
import { RemakingBanner } from "../components/DeletedView";

export function PurchaseScreen() {
  const { t } = useTranslation(["purchases", "settings", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const prefill = (location.state as { prefill?: PurchasePrefill } | null)?.prefill;
  // Bring back (plans/research/bills.md "Deleted bills"): the deleted purchase becomes the draft,
  // so it survives leaving the screen; the router state is then dropped. Layout effect: the old
  // draft is never painted.
  React.useLayoutEffect(() => {
    if (!prefill) return;
    const drafts = useDraftStore.getState();
    drafts.clear("purchase");
    drafts.setValue("purchase.party", prefill.party);
    drafts.setValue("purchase.billNumber", prefill.billNumber);
    drafts.setValue("purchase.notes", prefill.notes);
    if (prefill.discount) drafts.setValue("purchase.discount", prefill.discount);
    if (prefill.charges) drafts.setValue("purchase.charges", prefill.charges);
    if (prefill.warehouseId) drafts.setValue("purchase.warehouseId", prefill.warehouseId);
    drafts.setValue(
      "purchase.lines",
      prefill.lines.map((l) => ({ ...l, rowId: crypto.randomUUID() })),
    );
    drafts.setValue("purchase.remadeFromId", prefill.remadeFromId);
    // A copy never moves money by itself: with a supplier it goes on the khata until "Paid now" is ticked.
    drafts.setValue("purchase.paidNow", !prefill.party);
    navigate(location.pathname, { replace: true, state: null });
  }, [prefill, navigate, location.pathname]);
  const [remadeFromId] = useDraftState<string | null>("purchase.remadeFromId", null);
  // The bill being entered is a draft, like Sale/POS: it survives visiting other screens and
  // an app restart until it's saved (plans/research/drafts.md).
  const [party, setParty] = useDraftState<PickedParty | null>("purchase.party", null);
  const [billNumber, setBillNumber] = useDraftState("purchase.billNumber", "");
  const [lines, setLines] = useDraftState<PurchaseLine[]>("purchase.lines", []);
  // A batch item's line takes the batch and expiry from the box (plans/research/batches-and-expiry.md).
  const trackBatches = useFeature("trackBatches");
  const needsBatch = (line: PurchaseLine) => trackBatches && !!line.hasBatch;
  const [itemsError, setItemsError] = React.useState<string | null>(null);
  // Paying now moves money: people without purchases.pay (Stock Keeper) record the bill on credit.
  const canPay = useCan("purchases.pay");
  const [paidNowChoice, setPaidNow] = useDraftState("purchase.paidNow", true);
  const paidNow = canPay && paidNowChoice;
  const noSupplierLabel = t(canPay ? "purchases:cashPurchase" : "purchases:selectSupplier");
  const [payingAccountId, setPayingAccountId] = useDraftState<string | undefined>("purchase.payingAccountId", undefined);
  const [warehouseId, setWarehouseId] = useDraftState<string | undefined>("purchase.warehouseId", undefined);
  /** yyyy-mm-dd of an older bill being entered; null = today. */
  const [billDate, setBillDate] = useDraftState<string | null>("purchase.date", null);
  const [discount, setDiscount] = useDraftState<BillDiscountValue>("purchase.discount", NO_DISCOUNT);
  const [notes, setNotes] = useDraftState("purchase.notes", "");
  const [charges, setCharges] = useDraftState<BillChargesValue>("purchase.charges", NO_CHARGES);
  const [moreOpen, setMoreOpen] = React.useState(false);
  useHotkey("F8", () => setMoreOpen((v) => !v));

  // Whether the supplier's prices include sales tax: the shop's setting unless changed on this bill.
  const [supplierPricesIncludeTax, setSupplierPricesIncludeTax] = useDraftState<boolean | undefined>(
    "purchase.pricesIncludeTax",
    undefined,
  );
  const billTax = useBillTax();
  const taxMode = billTax.mode && { pricesIncludeTax: supplierPricesIncludeTax ?? billTax.mode.pricesIncludeTax };
  // In paisa, exactly as createPurchase works it out.
  const totals = calculateInvoiceTotals(
    lines.map((l) => ({
      ...pricedPerPack(l.qty, l.unitCost, factorOf(l)),
      tax: billTax.ruleFor(l.taxTypeId),
      discount: l.discount && discountForTotals(l.discount),
    })),
    discountForTotals(discount),
    taxMode,
    toPaisa(charges.amount ?? 0),
  );

  const saveMutation = useMutation({
    mutationFn: (input: CreatePurchaseInput & { amountPaid?: number }) => window.api.createPurchase(input),
    onError: (e) => setItemsError(ipcErrorMessage(e)),
    onSuccess: (purchase) => {
      toast.success(
        t("purchases:savedToast", {
          amount: formatMoney(purchase.total),
        }),
        party ? { description: party.name } : undefined,
      );
      invalidateBusinessData(queryClient);
      useDraftStore.getState().clear("purchase");
      navigate("/purchases");
    },
  });

  function addLine(item: PickedItem) {
    setItemsError(null);
    // The same item in the same pack again (a second scan of the carton) counts up its line, unless it has a note,
    // a discount or a typed batch of its own (another batch of the same medicine is a line of its own).
    const packingId = item.packingId ?? null;
    setLines((prev) => {
      const same = prev.find(
        (l) =>
          !l.description &&
          !l.discount?.value &&
          !(needsBatch(l) && l.batch?.batchNo.trim()) &&
          l.itemId === item.id &&
          (l.packingId ?? null) === packingId,
      );
      if (!same) return [...prev, newPurchaseLine(item)];
      return prev.map((l) => (l === same ? withDisplayQty(l, l.displayQty + 1) : l));
    });
  }

  function updateLine(rowId: string, patch: Partial<PurchaseLine>) {
    setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, ...patch } : l)));
  }

  function updateLineQtyInput(rowId: string, displayQty: number) {
    setLines((prev) => prev.map((l) => (l.rowId === rowId ? withDisplayQty(l, displayQty) : l)));
  }

  function setLinePack(rowId: string, packingId: string | null) {
    setLines((prev) => prev.map((l) => (l.rowId === rowId ? withPack(l, packingId) : l)));
  }

  function removeLine(rowId: string) {
    setLines((prev) => prev.filter((l) => l.rowId !== rowId));
  }

  function handleSave() {
    if (lines.length === 0) {
      setItemsError(t("purchases:addItemBeforeSaving"));
      return;
    }
    const noBatch = lines.find((l) => needsBatch(l) && !l.batch?.batchNo.trim());
    if (noBatch) {
      setItemsError(t("purchases:batchMissing", { name: noBatch.name }));
      return;
    }
    if (!party && !paidNow) {
      setItemsError(t(canPay ? "purchases:noSupplierMustPay" : "purchases:noSupplier"));
      return;
    }
    setItemsError(null);
    const input: CreatePurchaseInput & { amountPaid?: number } = {
      partyId: party?.id ?? null,
      billNumber: billNumber || undefined,
      date: billDateTimestamp(billDate),
      ...discountForSave(discount),
      charges: charges.amount || undefined,
      chargesLabel: charges.label.trim() || undefined,
      notes: notes.trim() || undefined,
      items: lines.map((l) => ({
        itemId: l.itemId,
        qty: l.qty,
        unitCost: l.unitCost,
        packingId: l.packingId ?? undefined,
        description: l.description,
        batch: needsBatch(l) ? l.batch : undefined,
        ...(l.discount ? discountForSave(l.discount) : {}),
      })),
      amountPaid: paidNow ? toRupees(totals.total) : 0,
      pricesIncludeTax: taxMode?.pricesIncludeTax,
      payingAccountId: paidNow ? payingAccountId : undefined,
      warehouseId,
      remadeFromId: remadeFromId ?? undefined,
    };
    saveMutation.mutate(input);
  }

  return (
    <div className={BILL_PAGE}>
      <PageHeader
        title={t("purchases:title")}
        back={{ to: "/purchases", label: t("purchases:list.back") }}
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/purchase-returns">
              <Undo2 className="h-4 w-4" aria-hidden="true" />
              {t("purchases:returnToSupplier")}
            </Link>
          </Button>
        }
      />

      {remadeFromId && (
        <RemakingBanner text={t("purchases:deleted.remaking")} onStartEmpty={() => useDraftStore.getState().clear("purchase")} />
      )}

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="flex min-w-64 max-w-md flex-1 flex-col gap-4">
            <PartyPicker label={t("purchases:supplier")} noneLabel={noSupplierLabel} value={party} onChange={setParty} />
            <WarehousePicker value={warehouseId} onChange={setWarehouseId} />
          </div>
          <BillMeta>
            <BillMetaRow label={t("purchases:billNumber")} htmlFor="purchase-bill-number">
              <Input id="purchase-bill-number" value={billNumber} onChange={(e) => setBillNumber(e.target.value)} />
            </BillMetaRow>
            <BillMetaRow label={t("common:date")} htmlFor="purchase-date">
              <BillDateField id="purchase-date" value={billDate} onChange={setBillDate} />
            </BillMetaRow>
          </BillMeta>
        </div>

        <div className="flex flex-col gap-2">
          <BillLines
            lines={lines}
            priceTitle={t("purchases:cost")}
            picker={
              <ItemPicker
                goodsOnly
                phone
                price="purchase"
                onSelect={addLine}
                placeholder={t("purchases:searchItemPlaceholder")}
              />
            }
            line={(line, index) => ({
              price: line.unitCost,
              amount: totals.lines[index]!.lineTotal,
              onQty: (qty) => updateLineQtyInput(line.rowId, qty),
              onPack: (id) => setLinePack(line.rowId, id),
              onUnit: (unit) => setLines((prev) => prev.map((l) => withUnit(l, line.itemId, unit))),
              onPrice: (unitCost) => updateLine(line.rowId, { unitCost }),
              onDescription: (description) => updateLine(line.rowId, { description }),
              onDiscount: (discount) => updateLine(line.rowId, { discount }),
              onRemove: () => removeLine(line.rowId),
              below: needsBatch(line) && (
                <BatchFields compact value={line.batch} onChange={(batch) => updateLine(line.rowId, { batch })} />
              ),
              labels: {
                qty: t("purchases:quantityFor", { name: line.name }),
                price: t("purchases:unitCostFor", { name: line.name }),
                remove: t("purchases:removeItem", { name: line.name }),
              },
            })}
          />
          {itemsError && (
            <p role="alert" aria-live="polite" className="text-caption text-danger-600">
              {itemsError}
            </p>
          )}
        </div>

        <BillSummary
          aside={
            <>
              <MoreOptions open={moreOpen} onToggle={() => setMoreOpen((v) => !v)}>
                <Input label={t("common:notes")} maxLength={255} value={notes} onChange={(e) => setNotes(e.target.value)} />
              </MoreOptions>
              {taxMode && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-caption font-medium text-neutral-700">{t("purchases:supplierPrices")}</span>
                  <ToggleGroup
                    label={t("purchases:supplierPrices")}
                    value={taxMode.pricesIncludeTax ? "include" : "add"}
                    onChange={(v) => setSupplierPricesIncludeTax(v === "include")}
                    options={[
                      { value: "include", label: t("settings:tax.pricesInclude") },
                      { value: "add", label: t("settings:tax.pricesAdd") },
                    ]}
                  />
                </div>
              )}
            </>
          }
          actions={
            <Button onClick={handleSave} isLoading={saveMutation.isPending} className="max-md:hidden">
              {t("purchases:savePurchase")}
            </Button>
          }
        >
          <BillTotals
            totals={totals}
            taxMode={taxMode}
            discount={
              <DiscountInput
                label={t("common:discount")}
                value={discount}
                onChange={setDiscount}
                className="h-10 w-32 max-md:h-12 max-md:rounded-xl"
              />
            }
            charges={<BillChargesField value={charges} onChange={setCharges} placeholder={t("purchases:chargesExample")} />}
          />
          {canPay && (
            <Checkbox checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} label={t("purchases:paidSupplierNow")} />
          )}
          {paidNow && <AccountPicker label={t("purchases:paidFrom")} value={payingAccountId} onChange={setPayingAccountId} />}
        </BillSummary>
      </Card>
      <PhoneSaveBar
        total={totals.total}
        label={t("purchases:savePurchase")}
        onSave={handleSave}
        isLoading={saveMutation.isPending}
      />
    </div>
  );
}
