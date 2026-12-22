import * as React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { useCan } from "../lib/use-can";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { MessageCircle, Undo2 } from "lucide-react";
import { Button, Input, Card, useToast } from "@business-suite/ui";
import { now, toPaisa } from "@business-suite/types";
import {
  billProfit,
  calculateInvoiceTotals,
  pricedPerPack,
  type CreateSaleInput,
  whatsAppUrl,
} from "@business-suite/core/client";
import { BillLines } from "../components/BillLines";
import { LineCostTip, useCostTip } from "../components/LineCostTip";
import { PhoneSaveBar } from "../components/PhoneActionBar";
import { ItemPicker, type PickedItem } from "../components/ItemPicker";
import { PartyPicker, type PickedParty } from "../components/PartyPicker";
import { InvoiceScreen } from "../components/InvoiceScreen";
import { loadSaleBill, type Bill } from "../lib/bill";
import { useHotkey } from "../lib/use-hotkey";
import { ipcErrorMessage } from "../lib/errors";
import { useErrorToast } from "../lib/use-error-toast";
import { useDraftState, useDraftStore } from "../lib/draft-store";
import { useBillTax } from "../lib/tax";
import { DiscountInput } from "../components/DiscountInput";
import { NO_DISCOUNT, discountForSave, discountForTotals, type BillDiscountValue } from "../lib/bill-discount";
import { BILL_PAGE, BillSummary, BillTotals, useShowBillProfit } from "../components/BillTotals";
import { HeldBills } from "../components/HeldBills";
import { PaymentTenders, usePaymentTenders, type ExchangeCredit, type Tender } from "../components/PaymentTenders";
import { WarehousePicker } from "../components/BillPickers";
import { invalidateBusinessData } from "../lib/invalidate";
import { billWhatsAppText } from "../lib/whatsapp";
import { factorOf, withDisplayQty, withPack, unitOf, withUnit, type PackedLine } from "../lib/line-packs";
import {
  BillChargesField,
  BillDateField,
  BillDueDateField,
  NO_CHARGES,
  type BillChargesValue,
  BillMeta,
  BillMetaRow,
  MoreOptions,
  billDateTimestamp,
} from "../components/BillFields";
import { dateInputValue, parseDateInputStart } from "../lib/date-range";
import { RemakingBanner } from "../components/DeletedView";

export interface LineItem extends PackedLine {
  rowId: string;
  itemId: string;
  name: string;
  /** The line's own note, printed under the name; unset = none. */
  description?: string;
  /** The line's own discount, before the bill discount; unset = none. */
  discount?: BillDiscountValue;
  unitPrice: number; // rupees, per base unit
  unitId: string | null;
  unitName: string | null;
  /** The item's sales tax type (null = the shop's default; lines from before: unknown, the default). */
  taxTypeId?: string | null;
  /** Paisa per base unit, for the owner's profit line only; unknown on lines reopened from a saved sale. */
  cost?: number | null;
  /** A custom line reopened from a POS bill: saved again under its own name (not "Other item"). */
  custom?: boolean;
}

/** Carried via router state when re-creating a voided sale's corrected replacement
 * (Sale Report's "Edit" action) — everything except the fresh rowId, assigned on arrival. */
export interface SalePrefill {
  party: PickedParty | null;
  lines: Omit<LineItem, "rowId">[];
  /** Set when editing a posted sale: saving voids this sale and posts the new one atomically. */
  replacesSaleId?: string;
  replacesInvoiceNumber?: string;
  /** Bring back: the deleted bill this new one makes again (plans/research/bills.md "Deleted bills"). */
  remadeFrom?: { saleId: string; invoiceNumber: string };
  /** The sale's date, when editing. */
  date?: number;
  /** The bill's discount (rupees), extra charges and due date, when editing. */
  discount?: BillDiscountValue;
  charges?: BillChargesValue;
  dueDate?: number | null;
  /** How the bill was paid and the return credit it used, when editing. */
  tenders?: Tender[];
  exchange?: ExchangeCredit;
}

export function SaleScreen() {
  const { t } = useTranslation(["sales", "pos", "common"]);
  const walkInLabel = t("common:walkInCustomer");
  const queryClient = useQueryClient();
  const canReturn = useCan("sales.return");
  // Discounts and lower prices need sales.discount (the backend refuses them otherwise).
  const canDiscount = useCan("sales.discount");
  const showError = useErrorToast();
  const location = useLocation();
  const navigate = useNavigate();
  const prefill = (location.state as { prefill?: SalePrefill } | null)?.prefill;
  // Opening a sale via "Edit" replaces the current draft with that sale — written into the
  // draft store, so it survives leaving the screen and an app restart like any draft. The
  // prefill is then dropped from history, so coming back later restores the draft instead of
  // resetting it. Layout effect: the old draft is never painted.
  React.useLayoutEffect(() => {
    if (!prefill) return;
    const drafts = useDraftStore.getState();
    drafts.clear("sale");
    drafts.setValue("sale.party", prefill.party);
    // Editing an older sale keeps its day (today stays "today").
    if (prefill.date && dateInputValue(prefill.date) !== dateInputValue(now()))
      drafts.setValue("sale.date", dateInputValue(prefill.date));
    if (prefill.discount) drafts.setValue("sale.discount", prefill.discount);
    if (prefill.charges) drafts.setValue("sale.charges", prefill.charges);
    if (prefill.tenders) drafts.setValue("sale.tenders", prefill.tenders);
    if (prefill.exchange) drafts.setValue("sale.exchange", prefill.exchange);
    if (prefill.dueDate) drafts.setValue("sale.dueDate", dateInputValue(prefill.dueDate));
    drafts.setValue(
      "sale.lines",
      prefill.lines.map((l) => ({ ...l, rowId: crypto.randomUUID() })),
    );
    if (prefill.replacesSaleId) {
      drafts.setValue("sale.replacing", { saleId: prefill.replacesSaleId, invoiceNumber: prefill.replacesInvoiceNumber });
    }
    if (prefill.remadeFrom) drafts.setValue("sale.remadeFrom", prefill.remadeFrom);
    navigate(location.pathname, { replace: true, state: null });
  }, [prefill, navigate, location.pathname]);
  const [party, setParty] = useDraftState<PickedParty | null>("sale.party", null);
  const [lines, setLines] = useDraftState<LineItem[]>("sale.lines", []);
  const [itemsError, setItemsError] = React.useState<string | null>(null);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [discount, setDiscount] = useDraftState<BillDiscountValue>("sale.discount", NO_DISCOUNT);
  /** yyyy-mm-dd of an older bill being entered; null = today. */
  const [billDate, setBillDate] = useDraftState<string | null>("sale.date", null);
  const [charges, setCharges] = useDraftState<BillChargesValue>("sale.charges", NO_CHARGES);
  /** yyyy-mm-dd picked for an unpaid khata bill; null = the customer's credit days. */
  const [dueDate, setDueDate] = useDraftState<string | null>("sale.dueDate", null);
  const { data: onboarding } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const { data: nextNumber } = useQuery({ queryKey: ["sales", "next-number"], queryFn: () => window.api.nextInvoiceNumber() });
  const [notes, setNotes] = useDraftState("sale.notes", "");
  const [invoice, setInvoice] = React.useState<Bill | null>(null);
  // Only the first save after "Edit" replaces the original; later sales on this screen are new.
  const [warehouseId, setWarehouseId] = useDraftState<string | undefined>("sale.warehouseId", undefined);
  const [replacing] = useDraftState<{ saleId: string; invoiceNumber?: string } | null>("sale.replacing", null);
  const [remadeFrom] = useDraftState<{ saleId: string; invoiceNumber: string } | null>("sale.remadeFrom", null);
  useDropEditOnLeave();

  // In paisa, exactly as createSale works it out.
  const billTax = useBillTax();
  const totals = calculateInvoiceTotals(
    lines.map((l) => ({
      ...pricedPerPack(l.qty, l.unitPrice, factorOf(l)),
      tax: billTax.ruleFor(l.taxTypeId),
      discount: canDiscount && l.discount ? discountForTotals(l.discount) : undefined,
    })),
    canDiscount ? discountForTotals(discount) : undefined,
    billTax.mode,
    toPaisa(charges.amount ?? 0),
    billTax.extraFor(party),
  );
  const payment = usePaymentTenders("sale", totals.total, !!party);
  const showProfit = useShowBillProfit();
  const showCostTip = useCostTip("sale");

  const saveMutation = useMutation({
    mutationFn: (input: CreateSaleInput & { replacesSaleId?: string }) => window.api.createSale(input),
    onError: (e) => setItemsError(ipcErrorMessage(e)),
    onSuccess: (sale) => {
      invalidateBusinessData(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["sales", "next-number"] });
      // Notes print on this copy only: they aren't stored with the sale.
      const billNotes = notes || null;
      // The whole bill starts fresh: lines, customer, tenders, exchange credit, edit marker.
      useDraftStore.getState().clear("sale");
      // Returned, so Save stays busy until the invoice is up; a failure here never looks like an unsaved sale.
      return loadSaleBill(sale.id)
        .then((bill) => setInvoice({ ...bill, notes: billNotes }))
        .catch((e) => showError(e, t("sales:billLoadFailed")));
    },
  });

  /** Done with the bill: back to the Sales list, where the new sale is at the top. */
  function finishInvoice() {
    navigate("/sales");
  }

  function addLine(item: PickedItem) {
    setItemsError(null);
    const line: LineItem = {
      rowId: crypto.randomUUID(),
      itemId: item.id,
      name: item.name,
      qty: 1,
      displayQty: 1,
      unitPrice: item.salePrice,
      unitId: item.unitId,
      unitName: item.unitName,
      packs: item.packs,
      packingId: null,
      taxTypeId: item.taxTypeId,
      cost: item.cost,
    };
    // A scanned carton barcode adds a carton. The same item in the same pack again (picked twice,
    // a second scan) counts up its line, as on purchases, unless that line's price was changed
    // or it has a note (a serial number, a colour) or a discount of its own.
    const packingId = item.packingId ?? null;
    setLines((prev) => {
      const same = prev.find(
        (l) =>
          !l.custom &&
          !l.description &&
          !l.discount?.value &&
          l.itemId === item.id &&
          (l.packingId ?? null) === packingId &&
          l.unitPrice === item.salePrice,
      );
      if (same) return prev.map((l) => (l === same ? withDisplayQty(l, l.displayQty + 1) : l));
      return [...prev, packingId ? withPack(line, packingId) : line];
    });
  }

  function updateLine(rowId: string, patch: Partial<LineItem>) {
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

  function buildSaleInput(): CreateSaleInput & { replacesSaleId?: string } {
    return {
      partyId: party?.id ?? null,
      date: billDateTimestamp(billDate),
      items: lines.map((l) => ({
        ...(l.custom ? { name: l.name } : { itemId: l.itemId, packingId: l.packingId ?? undefined }),
        qty: l.qty,
        unitPrice: l.unitPrice,
        description: l.description,
        ...(canDiscount && l.discount ? discountForSave(l.discount) : {}),
      })),
      ...(canDiscount ? discountForSave(discount) : {}),
      charges: charges.amount || undefined,
      chargesLabel: charges.label.trim() || undefined,
      dueDate: dueDate ? parseDateInputStart(dueDate) : undefined,
      notes: notes || undefined,
      payments: payment.summary.payments,
      exchangeReturnId: payment.exchange?.returnId,
      warehouseId,
      channel: "invoice",
      replacesSaleId: replacing?.saleId,
      remadeFromSaleId: remadeFrom?.saleId,
    };
  }

  function handleSave() {
    if (lines.length === 0) {
      setItemsError(t("sales:addItemBeforeSaving"));
      return;
    }
    if (payment.summary.problem) {
      setItemsError(t(`sales:payment.problem.${payment.summary.problem}`));
      return;
    }
    setItemsError(null);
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
    const message = billWhatsAppText(
      t,
      party?.name ?? walkInLabel,
      lines.map((l, i) => ({ name: l.name, qty: l.displayQty, unit: unitOf(l), amount: totals.lines[i]!.lineTotal })),
      totals.total,
    );
    const url = whatsAppUrl(message, party?.phone);
    try {
      await window.api.openExternal(url);
    } catch (e) {
      showError(e, t("sales:whatsappFailed"));
    }
  }

  if (invoice) {
    return <InvoiceScreen invoice={invoice} onDone={finishInvoice} />;
  }

  return (
    <div className={BILL_PAGE}>
      <PageHeader
        title={replacing ? t("sales:editTitle", { invoiceNumber: replacing.invoiceNumber ?? "" }) : t("sales:title")}
        back={{ to: "/sales", label: t("sales:backToList") }}
        actions={
          <>
            <HeldBills
              screen="sale"
              cart={
                lines.length
                  ? { itemCount: lines.reduce((n, l) => n + l.qty, 0), total: totals.total, partyName: party?.name ?? null }
                  : null
              }
              holdBlockedReason={replacing ? t("sales:held.editingBlocked") : undefined}
            />
            {canReturn && (
              <Button asChild variant="outline" size="sm">
                <Link to="/returns">
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                  {t("common:returnItems")}
                </Link>
              </Button>
            )}
          </>
        }
      />
      {replacing && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-warning-200 bg-warning-50 px-4 py-3 text-body text-warning-800"
        >
          <span>{t("sales:editingBanner", { invoiceNumber: replacing.invoiceNumber ?? "" })}</span>
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => useDraftStore.getState().clear("sale")}>
            {t("sales:cancelChanges")}
          </Button>
        </div>
      )}

      {remadeFrom && (
        <RemakingBanner
          text={t("sales:remakingBanner", { invoiceNumber: remadeFrom.invoiceNumber })}
          onStartEmpty={() => useDraftStore.getState().clear("sale")}
        />
      )}

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-64 max-w-md flex-1">
            <PartyPicker label={t("sales:customer")} noneLabel={walkInLabel} value={party} onChange={setParty} />
          </div>
          <BillMeta>
            {!replacing && nextNumber && (
              <BillMetaRow label={t("sales:invoiceNo")}>
                <p className="text-end text-body font-semibold tabular-nums text-neutral-900">{nextNumber}</p>
              </BillMetaRow>
            )}
            <BillMetaRow label={t("common:date")} htmlFor="sale-date">
              <BillDateField id="sale-date" value={billDate} onChange={setBillDate} />
            </BillMetaRow>
            {party && payment.summary.onKhata > 0 && (
              <BillMetaRow label={t("sales:dueDate")} htmlFor="sale-due-date">
                <BillDueDateField
                  id="sale-due-date"
                  value={dueDate}
                  billDate={billDate}
                  creditDays={party.creditDays ?? onboarding?.business?.defaultCreditDays ?? 30}
                  onChange={setDueDate}
                />
              </BillMetaRow>
            )}
          </BillMeta>
        </div>
        <WarehousePicker value={warehouseId} onChange={setWarehouseId} />

        <div className="flex flex-col gap-2">
          <BillLines
            lines={lines}
            priceTitle={t("pos:cart.price")}
            picker={<ItemPicker sellHere price="sale" onSelect={addLine} />}
            line={(line, index) => ({
              price: line.unitPrice,
              amount: totals.lines[index]!.lineTotal,
              onQty: (qty) => updateLineQtyInput(line.rowId, qty),
              onPack: (id) => setLinePack(line.rowId, id),
              onUnit: (unit) => setLines((prev) => prev.map((l) => withUnit(l, line.itemId, unit))),
              onPrice: (unitPrice) => updateLine(line.rowId, { unitPrice }),
              onDescription: (description) => updateLine(line.rowId, { description }),
              onDiscount: canDiscount ? (discount) => updateLine(line.rowId, { discount }) : undefined,
              onRemove: () => removeLine(line.rowId),
              labels: {
                qty: t("sales:quantityFor", { name: line.name }),
                price: t("sales:unitPriceFor", { name: line.name }),
                remove: t("sales:removeItem", { name: line.name }),
              },
              priceLocked: canDiscount ? undefined : t("sales:priceLocked"),
              costTip: showCostTip && (
                <LineCostTip
                  name={line.name}
                  cost={line.cost}
                  factor={factorOf(line)}
                  baseQty={line.qty}
                  amount={totals.lines[index]!.lineTotal}
                />
              ),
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
            <MoreOptions open={moreOpen} onToggle={() => setMoreOpen((v) => !v)}>
              <Input label={t("common:notes")} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </MoreOptions>
          }
          actions={
            <>
              <Button variant="outline" onClick={handleWhatsAppShare}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {t("sales:whatsappShare")}
              </Button>
              <Button onClick={handleSave} isLoading={saveMutation.isPending} className="max-md:hidden">
                {t("sales:saveSale")} <span className="text-caption opacity-75">[F9]</span>
              </Button>
            </>
          }
        >
          <BillTotals
            totals={totals}
            taxMode={billTax.mode}
            discount={
              canDiscount && (
                <DiscountInput
                  label={t("common:discount")}
                  value={discount}
                  onChange={setDiscount}
                  className="h-10 w-32 max-md:h-12 max-md:rounded-xl"
                />
              )
            }
            charges={<BillChargesField value={charges} onChange={setCharges} placeholder={t("sales:chargesExample")} />}
            profit={showProfit && lines.length ? billProfit(totals, lines) : null}
          />
          {(lines.length > 0 || payment.exchange) && <PaymentTenders state={payment} partyId={party?.id ?? null} />}
        </BillSummary>
      </Card>
      <PhoneSaveBar total={totals.total} label={t("sales:saveSale")} onSave={handleSave} isLoading={saveMutation.isPending} />
    </div>
  );
}

/** How many Sale screens are open (StrictMode mounts one twice in development). */
let openSaleScreens = 0;

/**
 * Changing an old bill is never kept for later (QuickBooks, Zoho, Vyapar): leaving the Sale
 * screen throws the changes away, so "Add sale" always starts empty and the old bill stays as
 * it was. A new bill in progress is kept as before (plans/research/drafts.md). A toast offers
 * to go back, in case the user left by mistake.
 */
function useDropEditOnLeave() {
  const { t } = useTranslation("sales");
  const toast = useToast();
  React.useEffect(() => {
    openSaleScreens++;
    return () => {
      openSaleScreens--;
      // After the moment: a StrictMode remount (or a quick way back) keeps the edit.
      setTimeout(() => {
        if (openSaleScreens > 0) return;
        const { values, clear, setValue } = useDraftStore.getState();
        const edit = values["sale.replacing"] as { invoiceNumber?: string } | undefined;
        if (!edit) return;
        const saved = Object.entries(values).filter(([key]) => key.startsWith("sale."));
        clear("sale");
        toast.info(t("editLeft", { invoiceNumber: edit.invoiceNumber ?? "" }), {
          action: {
            label: t("editGoBack"),
            onClick: () => {
              for (const [key, value] of saved) setValue(key, value);
              window.location.hash = "#/sales/new";
            },
          },
        });
      }, 0);
    };
  }, [t, toast]);
}
