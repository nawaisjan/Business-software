import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  History,
  Inbox,
  Keyboard,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  PackagePlus,
  ScanBarcode,
  Trash2,
  Tag,
  Smartphone,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  ConfirmDialog,
  Drawer,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Kbd,
  Modal,
  useDebouncedValue,
  useIsPhone,
  useMediaQuery,
  useToast,
} from "@business-suite/ui";
import { formatMoney, now, toPaisa, toRupees } from "@business-suite/types";
import {
  billProfit,
  calculateInvoiceTotals,
  pricedPerPack,
  roundQty,
  sameFormula,
  type CreateSaleInput,
} from "@business-suite/core/client";
import { useShowBillProfit } from "../components/BillTotals";
import { useBillTax } from "../lib/tax";
import type { ItemPack, ItemWithStock } from "@business-suite/core";
import type { Item } from "@business-suite/db";
import { useItemList } from "../lib/item-lists";
import { LooseQty } from "./pos/LooseQty";
import { PartyBalanceLine, PartyPicker, type PickedParty } from "../components/PartyPicker";
import { usePageTitle } from "../lib/page-bar";
import { PartyFormModal } from "../components/PartyFormModal";
import { ReceiptScreen } from "../components/ReceiptScreen";
import { loadSaleBill, type Bill } from "../lib/bill";
import { AddItemModal } from "../components/AddItemModal";
import { useHotkey } from "../lib/use-hotkey";
import { ipcErrorMessage } from "../lib/errors";
import { useDraftState, useDraftStore } from "../lib/draft-store";
import { invalidateBusinessData } from "../lib/invalidate";
import { HeldBills } from "../components/HeldBills";
import { ShiftStatusChip } from "../components/ShiftStatusChip";
import { usePaymentTenders } from "../components/PaymentTenders";
import { WarehousePicker } from "../components/BillPickers";
import type { BillChargesValue } from "../components/BillFields";
import { useDeviceSettings } from "../lib/device-settings";
import { useErrorToast } from "../lib/use-error-toast";
import { useBarcodeScanner } from "../lib/use-barcode-scanner";
import { findSaleByNumber } from "../lib/bill-scan";
import { CameraScanButton } from "../components/CameraScanner";
import { useCan } from "../lib/use-can";
import { ProductBrowser, useSellHereItems, type ProductBrowserHandle } from "./pos/ProductBrowser";
import { useFeature } from "../lib/features";
import { PosCart, baseQty, discountProblem, type BillDiscount, type PosLine } from "./pos/PosCart";
import { PosPayment } from "./pos/PosPayment";
import { usePosPrefs } from "./pos/pos-prefs";
import { RecentSales } from "./pos/RecentSales";
import { PriceCheck } from "./pos/PriceCheck";
import { PhoneScannerChip, PhoneScannerDialog, usePhoneScanner, usePhoneScannerAvailable } from "../components/PhoneScanner";
import { CustomItem } from "./pos/CustomItem";
import { setFullScreen, useIsFullScreen } from "../lib/full-screen";
import { playPosSound } from "./pos/pos-sounds";

/** What the register can put on a bill: an item from the grid, a search, a scan or Price check. */
type SellableItem = Pick<ItemWithStock, "id" | "name" | "sku" | "salePrice" | "purchasePrice" | "taxTypeId" | "unitId"> & {
  averageCost?: number | null;
  currentStock?: number;
  cantSell?: number;
};

/** Below this window width the bill moves into a drawer opened from a bar at the bottom. */
const WIDE = "(min-width: 1100px)";

/**
 * The register (plans/research/pos-ui.md): products on the left (scan, search, or tap a card),
 * the bill on the right with a payment step inside it. Same createSale as New Sale. The cart is
 * a draft: it survives other screens, and Hold/Resume park it (every "pos." draft value).
 */
export function PosScreen() {
  const { t } = useTranslation(["pos", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  // Out of stock: another brand with the same formula, in stock here (plans/research/shop-types.md, 1b).
  const trackFormula = useFeature("trackFormula");
  const { data: hereItems } = useSellHereItems();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const browserRef = React.useRef<ProductBrowserHandle>(null);
  const [search, setSearch] = React.useState("");
  const [lines, setLines] = useDraftState<PosLine[]>("pos.lines", []);
  const [party, setParty] = useDraftState<PickedParty | null>("pos.party", null);
  const [warehouseId, setWarehouseId] = useDraftState<string | undefined>("pos.warehouseId", undefined);
  const [discount, setDiscount] = useDraftState<BillDiscount | null>("pos.discount", null);
  /** Delivery, packing…: on top of the goods, not taxed (null = none added). */
  const [charges, setCharges] = useDraftState<BillChargesValue | null>("pos.charges", null);
  const [step, setStep] = React.useState<"cart" | "pay">("cart");
  const [selectedRowId, setSelectedRowId] = React.useState<string | null>(null);
  const [flash, setFlash] = React.useState<{ rowId: string; n: number } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [unknownCode, setUnknownCode] = React.useState<string | null>(null);
  const [newItem, setNewItem] = React.useState<{ name?: string; sku?: string } | null>(null);
  // A loose item waiting for "how much?" (plans/research/selling-in-parts.md, 2c).
  const [loose, setLoose] = React.useState<{ item: SellableItem; unitName: string; decimals: number } | null>(null);
  const { data: units = [] } = useItemList("units");
  const [confirmClear, setConfirmClear] = React.useState(false);
  const [shortcutsOpen, setShortcutsOpen] = React.useState(false);
  const [cartOpen, setCartOpen] = React.useState(false);
  // The bill on screen: just paid (`saved`, with the change to give) or opened again from Recent sales.
  const [receipt, setReceipt] = React.useState<{ bill: Bill; saved?: { change: number } } | null>(null);
  const [recentOpen, setRecentOpen] = React.useState(false);
  const fullScreen = useIsFullScreen();
  const navigate = useNavigate();
  // Full screen belongs to the register: leaving it brings the menu back.
  React.useEffect(() => () => void setFullScreen(false).catch(() => undefined), []);
  const wide = useMediaQuery(WIDE);
  // Phones: the keyboard would cover the items, so the search waits to be tapped.
  const isPhone = useIsPhone();
  usePageTitle(t("nav:pos"));
  const canDiscount = useCan("sales.discount");
  const canAddItems = useCan("items.manage");
  const canReturn = useCan("sales.return");
  const canAddCustomers = useCan("parties.manage");
  /** The name typed when "Add a new customer" was picked; null = the form is closed. */
  const [newCustomer, setNewCustomer] = React.useState<string | null>(null);
  const [priceCheckOpen, setPriceCheckOpen] = React.useState(false);
  const [cameraOpen, setCameraOpen] = React.useState(false);
  const [phoneOpen, setPhoneOpen] = React.useState(false);
  // Codes from a phone land like the scanner gun's (`scanned` is declared below).
  const phoneScanner = usePhoneScanner((code) => scanned(code));
  const phoneAvailable = usePhoneScannerAvailable();
  /** The custom item form, with the name typed so far; null = closed. */
  const [customName, setCustomName] = React.useState<string | null>(null);
  const sounds = usePosPrefs((s) => s.sounds);
  const setSounds = usePosPrefs((s) => s.setSounds);
  const device = useDeviceSettings();
  const hasNetworkDrawer = device.drawer === "network";
  const showError = useErrorToast();

  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  // Name search waits for a pause in typing; a scanner's Enter (exact code) never waits.
  const debouncedSearch = useDebouncedValue(search, 150);

  // A discount the user may not give (e.g. a held bill resumed by a cashier) isn't applied.
  const activeDiscount = canDiscount && discount && discount.value > 0 ? discount : null;
  // In paisa, exactly as createSale works it out.
  const billTax = useBillTax();
  const paisa = calculateInvoiceTotals(
    lines.map((l) => ({ ...pricedPerPack(baseQty(l), l.unitPrice, l.pack?.factor ?? 1), tax: billTax.ruleFor(l.taxTypeId) })),
    activeDiscount?.kind === "flat"
      ? { flatAmount: toPaisa(activeDiscount.value) }
      : activeDiscount
        ? { percent: activeDiscount.value }
        : undefined,
    billTax.mode,
    toPaisa(charges?.amount ?? 0),
    billTax.extraFor(party),
  );
  const payment = usePaymentTenders("pos", paisa.total, !!party);
  const showProfit = useShowBillProfit();
  const itemCount = lines.reduce((n, l) => n + l.qty, 0);

  async function openDrawer(reason: "sale" | "manual") {
    try {
      await window.api.openCashDrawer(reason);
    } catch (e) {
      showError(e, t("pos:drawerFailed"));
    }
  }

  const saveMutation = useMutation({
    mutationFn: (input: CreateSaleInput) => window.api.createSale(input),
    onError: (e) => {
      setError(ipcErrorMessage(e));
      playPosSound("error");
    },
    onSuccess: (sale) => {
      invalidateBusinessData(queryClient);
      // Cash came in or went out (change, credit paid back): open the drawer.
      const isCash = (id: string) => payment.accounts.find((a) => a.id === id)?.type === "cash";
      const cashMoved =
        payment.summary.change > 0 || payment.summary.paidOut > 0 || payment.summary.payments.some((p) => isCash(p.accountId));
      if (cashMoved && hasNetworkDrawer && device.openDrawerOnCash) void openDrawer("sale");
      // The bill comes from the saved sale (a reprint matches it); only the cash handed over is the till's.
      // Returned, so the sale stays "saving" until the bill is up (no second sale from a double press).
      const received = payment.summary.payments.filter((p) => isCash(p.accountId)).reduce((s, p) => s + toPaisa(p.amount), 0);
      const change = payment.summary.change;
      // The sale is saved: the cart goes now, not on "New sale", so a reload or crash while the bill is
      // up can never bring back the sold items (and sell them twice).
      useDraftStore.getState().clear("pos");
      return loadSaleBill(sale.id, { cash: { received, change } })
        .then((bill) => setReceipt({ bill, saved: { change } }))
        .catch((e) => {
          // The sale is saved: never let this look like it failed (a retry would sell twice).
          showError(e, t("pos:billLoadFailed"));
          finishSale();
        });
    },
  });

  function resetSale() {
    // The whole cart, tenders, discount and any exchange credit start fresh.
    useDraftStore.getState().clear("pos");
    setSearch("");
    setUnknownCode(null);
    setStep("cart");
    setSelectedRowId(null);
    setFlash(null);
    setError(null);
    setCartOpen(false);
  }

  function finishSale() {
    setReceipt(null);
    resetSale();
    if (!isPhone) searchRef.current?.focus();
  }

  function addItem(item: SellableItem, found?: ItemPack | null) {
    const instead = inStockInstead(item.id);
    const offer = instead && {
      description: t("pos:sameFormula.description", { name: instead.name, price: formatMoney(instead.salePrice) }),
      action: { label: t("pos:sameFormula.add"), onClick: () => addItem(instead) },
    };
    // Only expired (or stopped) batches left: the sale would be refused, so say it now.
    if (item.cantSell && (item.currentStock ?? 0) - item.cantSell <= 0) {
      toast.error(t("pos:expiredItem", { name: item.name }), offer || undefined);
      return;
    }
    if (offer) toast.info(t("pos:sameFormula.title", { name: item.name }), offer);
    // Sold loose (its unit takes parts, like Kg): ask how much first. A pack (a 50 Kg bag) adds whole.
    const unit = found ? undefined : units.find((u) => u.id === item.unitId);
    if (unit && unit.decimals > 0) {
      setLoose({ item, unitName: unit.name, decimals: unit.decimals });
      return;
    }
    putLine(item, found, 1);
  }

  /**
   * Puts `qty` of an item on the bill: a new line, or more on its line. `soldFor` (rupees per unit): sold by
   * rupees ("Rs 100 ki cheeni"), always its own line at that price, so it stays the amount asked for.
   */
  function putLine(item: SellableItem, found: ItemPack | null | undefined, qty: number, soldFor?: number) {
    const pack = found ? { packingId: found.id, name: found.unitName, factor: found.factor } : null;
    // Draft updaters run at once on the latest cart, so two quick scans never make two lines.
    // A scanned carton is its own line (Chai Cup · Carton ×12), apart from single pieces.
    let rowId: string = crypto.randomUUID();
    setLines((prev) => {
      const existing =
        soldFor == null &&
        prev.find((l) => l.itemId === item.id && !l.byAmount && (l.pack?.packingId ?? null) === (pack?.packingId ?? null));
      if (!existing) {
        const price = toRupees(item.salePrice);
        return [
          ...prev,
          {
            rowId,
            itemId: item.id,
            sku: item.sku,
            name: item.name,
            qty,
            unitPrice: soldFor ?? price,
            listPrice: price,
            cost: item.averageCost ?? item.purchasePrice,
            taxTypeId: item.taxTypeId,
            unitId: item.unitId,
            pack,
            ...(soldFor != null && { byAmount: true }),
          },
        ];
      }
      rowId = existing.rowId;
      return prev.map((l) => (l === existing ? { ...l, qty: roundQty(l.qty + qty) } : l));
    });
    lineAdded(rowId);
  }

  /** A medicine with nothing sellable here: the first brand with the same formula that has some. */
  function inStockInstead(itemId: string): ItemWithStock | undefined {
    const full = trackFormula ? hereItems?.find((i) => i.id === itemId) : undefined;
    if (!full?.formula || full.isService || full.currentStock - full.cantSell > 0) return undefined;
    return sameFormula(full, hereItems!).same.find((i) => i.currentStock - i.cantSell > 0);
  }

  /** A custom line: always its own line, never merged with another. */
  function addCustom(name: string, price: number) {
    const rowId = crypto.randomUUID();
    setLines((prev) => [
      ...prev,
      { rowId, itemId: "", sku: null, name, qty: 1, unitPrice: price, listPrice: price, custom: true },
    ]);
    lineAdded(rowId);
  }

  function lineAdded(rowId: string) {
    setFlash((f) => ({ rowId, n: (f?.n ?? 0) + 1 }));
    setError(null);
    setUnknownCode(null);
    setSearch("");
    // Adding changes the total: back to the bill.
    setStep("cart");
    playPosSound("ok");
  }

  /**
   * An exact code, scanned or typed: adds the item with it, or opens the return for the bill with that
   * number (the barcode on every bill). true = done, false = nothing has it, a sentence = why not
   * (already shown on the register).
   */
  async function actOnCode(code: string): Promise<boolean | string> {
    const refuse = (problem: string) => {
      setError(problem);
      playPosSound("error");
      return problem;
    };
    try {
      const found = await window.api.findItemByCode(code.trim());
      if (found?.soldHere === false) return refuse(t("pos:notSoldHere", { name: found.item.name }));
      if (found) {
        addItem(found.item, found.pack);
        return true;
      }
      const sale = canReturn ? await findSaleByNumber(code) : null;
      if (!sale) return false;
      if (sale.voidedAt) return refuse(t("returns:find.billVoided", { number: sale.invoiceNumber }));
      startReturn(sale.id);
      return true;
    } catch (err) {
      return refuse(ipcErrorMessage(err));
    }
  }

  function unknown(code: string) {
    setUnknownCode(code);
    playPosSound("error");
  }

  async function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const term = search.trim();
    if (e.key === "ArrowDown" && browserRef.current?.focusFirst()) return e.preventDefault();
    if (e.key === "Escape" && search) return setSearch("");
    if (e.key !== "Enter" || !term) return;
    e.preventDefault();
    // An item's code or a bill's number first; otherwise a single match is added, several are chosen from.
    if (await actOnCode(term)) return;
    const matches = await queryClient.fetchQuery({
      queryKey: ["items", "here", term],
      queryFn: () => window.api.listItems(term, { sellHere: true }),
    });
    if (matches.length === 1) addItem(matches[0]!);
    else if (matches.length > 1) browserRef.current?.focusFirst();
    else playPosSound("error");
  }

  function goToPayment() {
    if (!lines.length) {
      setError(t("pos:addItemBeforeSaving"));
      playPosSound("error");
      return;
    }
    if (discountProblem(activeDiscount, paisa.subtotal)) return playPosSound("error");
    setError(null);
    setSelectedRowId(null);
    setStep("pay");
    if (!wide) setCartOpen(true);
  }

  function completeSale() {
    if (saveMutation.isPending) return;
    if (payment.summary.problem) {
      playPosSound("error");
      return;
    }
    setError(null);
    saveMutation.mutate({
      partyId: party?.id ?? null,
      date: now(),
      items: lines.map((l) =>
        l.custom
          ? { name: l.name, qty: l.qty, unitPrice: l.unitPrice }
          : { itemId: l.itemId, qty: baseQty(l), unitPrice: l.unitPrice, packingId: l.pack?.packingId },
      ),
      ...(activeDiscount?.kind === "flat"
        ? { discountFlat: activeDiscount.value }
        : activeDiscount
          ? { discountPercent: activeDiscount.value }
          : {}),
      charges: charges?.amount || undefined,
      chargesLabel: (charges?.amount && charges.label.trim()) || undefined,
      payments: payment.summary.payments,
      exchangeReturnId: payment.exchange?.returnId,
      warehouseId,
      channel: "pos",
    });
  }

  function removeLine(rowId: string) {
    setLines((prev) => prev.filter((l) => l.rowId !== rowId));
    if (selectedRowId === rowId) setSelectedRowId(null);
  }

  // Shortcuts (listed in the "?" dialog). Off while the receipt or a dialog is up.
  const dialogOpen =
    !!newItem ||
    confirmClear ||
    shortcutsOpen ||
    recentOpen ||
    newCustomer !== null ||
    priceCheckOpen ||
    customName !== null ||
    cameraOpen ||
    phoneOpen;
  const keys = !receipt && !dialogOpen;
  const target = selectedRowId ?? lines.at(-1)?.rowId ?? null;
  useHotkey("F1", () => searchRef.current?.focus(), { enabled: keys });
  useHotkey("F8", () => setRecentOpen(true), { enabled: keys });
  useHotkey(
    "F2",
    () => {
      if (!target) return;
      setStep("cart");
      setSelectedRowId(target);
      requestAnimationFrame(() => document.getElementById(`qty-${target}`)?.focus());
    },
    { enabled: keys },
  );
  useHotkey(
    "F3",
    () => {
      setStep("cart");
      if (!wide) setCartOpen(true);
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>("#pos-customer input")?.focus());
    },
    { enabled: keys },
  );
  useHotkey("F4", () => target && removeLine(target), { enabled: keys && step === "cart" });
  useHotkey("F9", () => (step === "cart" ? goToPayment() : completeSale()), { enabled: keys });
  useHotkey("F10", () => void openDrawer("manual"), { enabled: keys && hasNetworkDrawer });
  useHotkey("?", () => setShortcutsOpen(true), { enabled: keys });
  useHotkey(
    "Escape",
    () => {
      if (step === "pay") setStep("cart");
      else if (selectedRowId) setSelectedRowId(null);
      else setUnknownCode(null);
    },
    { enabled: keys && (step === "pay" || !!selectedRowId || !!unknownCode), allowInInputs: step === "pay" },
  );
  /** A scan from the scanner gun or the camera (the outcome as actOnCode gives it). */
  async function scanned(code: string): Promise<boolean | string> {
    const outcome = await actOnCode(code);
    if (outcome === false) unknown(code);
    return outcome;
  }
  // A scan lands even when the search box isn't focused.
  useBarcodeScanner(scanned, keys);

  if (receipt) {
    return (
      <ReceiptScreen
        bill={receipt.bill}
        printerType={onboardingStatus?.business.printerPreference ?? "a4"}
        // A reprint goes back to the bill being rung up, untouched.
        onDone={receipt.saved ? finishSale : () => setReceipt(null)}
        // Phones: no print window after every sale (rarely a printer there); Print and Share are on the receipt.
        autoPrint={!!receipt.saved && device.autoPrintReceipt && !isPhone}
        saved={receipt.saved}
      />
    );
  }

  function openBill(saleId: string) {
    loadSaleBill(saleId)
      .then((bill) => {
        setRecentOpen(false);
        setReceipt({ bill });
      })
      .catch((e) => showError(e, t("pos:billLoadFailed")));
  }

  // The return screen brings the cashier back here when done; the bill being rung up is kept (a draft).
  const startReturn = (saleId: string | null) =>
    navigate(saleId ? `/returns?sale=${encodeURIComponent(saleId)}&from=pos` : "/returns?from=pos");

  // One line: customer, hold/held and clear, so the bill gets the room.
  const cartHeader = (
    <>
      {/* In the drawer (narrow windows) its own title says this. */}
      {wide && <h2 className="sr-only">{t("pos:cart.title")}</h2>}
      <div className="flex flex-wrap items-center gap-2">
        <div id="pos-customer" className="min-w-0 flex-1 max-md:basis-full">
          <PartyPicker
            hideLabel
            label={isPhone ? t("pos:customer") : `${t("pos:customer")} (F3)`}
            noneLabel={t("common:walkInCustomer")}
            value={party}
            onChange={setParty}
            onAddNew={canAddCustomers ? setNewCustomer : undefined}
            fullWidth
            trailing={<Kbd className="pointer-events-none me-2">F3</Kbd>}
          />
        </div>
        <HeldBills screen="pos" cart={lines.length ? { itemCount, total: paisa.total, partyName: party?.name ?? null } : null} />
        {hasNetworkDrawer && (
          <Button variant="ghost" size="sm" onClick={() => void openDrawer("manual")} title={t("pos:openDrawer")}>
            <Inbox className="h-4 w-4" aria-hidden="true" />
            <Kbd>F10</Kbd>
            <span className="sr-only">{t("pos:openDrawer")}</span>
          </Button>
        )}
        {lines.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmClear(true)}
            aria-label={t("pos:cart.clear")}
            title={t("pos:cart.clear")}
            className="px-2 text-neutral-500 hover:text-danger-600 max-md:ms-auto"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      {party && <PartyBalanceLine partyId={party.id} />}
      <WarehousePicker value={warehouseId} onChange={setWarehouseId} />
    </>
  );

  const panel =
    step === "pay" ? (
      <PosPayment
        payment={payment}
        partyId={party?.id ?? null}
        total={paisa.total}
        onBack={() => setStep("cart")}
        onComplete={completeSale}
        isSaving={saveMutation.isPending}
        error={error}
      />
    ) : (
      <PosCart
        lines={lines}
        selectedRowId={selectedRowId}
        onSelect={setSelectedRowId}
        flash={flash}
        onQty={(rowId, qty) => setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, qty: Math.max(1, qty) } : l)))}
        onPrice={(rowId, unitPrice) => setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, unitPrice } : l)))}
        onPack={(rowId, pack) => setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, pack } : l)))}
        onRemove={removeLine}
        canDiscount={canDiscount}
        discount={canDiscount ? discount : null}
        onDiscount={setDiscount}
        charges={charges}
        onCharges={setCharges}
        totals={paisa}
        taxMode={billTax.mode}
        profit={
          showProfit && lines.length
            ? billProfit(
                paisa,
                lines.map((l) => ({ qty: baseQty(l), cost: l.cost })),
              )
            : null
        }
        onPay={goToPayment}
        header={cartHeader}
      />
    );

  return (
    <div className="flex h-full min-h-0 gap-4">
      <section className="flex min-w-0 flex-1 flex-col gap-3" aria-label={t("pos:products")}>
        {/* On a phone the search and camera get their own line; the other buttons wrap below. */}
        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap">
          <div className="flex min-w-0 basis-full gap-2 sm:flex-1 sm:basis-auto">
            <div className="relative flex-1">
              <ScanBarcode
                className="pointer-events-none absolute start-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-400"
                aria-hidden="true"
              />
              <input
                ref={searchRef}
                autoFocus={!isPhone}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t("pos:searchPlaceholder")}
                aria-label={t("pos:searchLabel")}
                className="h-12 w-full rounded-lg border border-neutral-300 bg-white pe-14 ps-11 text-body text-neutral-900 max-md:rounded-xl max-md:text-[16px] shadow-card placeholder:text-neutral-400 focus-visible:border-accent-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500/30"
              />
              {search ? (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label={t("pos:clearSearch")}
                  className="absolute end-3 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : (
                <Kbd className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2">F1</Kbd>
              )}
            </div>
            <CameraScanButton continuous onCode={scanned} onOpenChange={setCameraOpen} className="h-12 w-12" />
          </div>
          <PhoneScannerChip scanner={phoneScanner} onOpen={() => setPhoneOpen(true)} />
          <ShiftStatusChip />
          <Button
            variant="outline"
            size="sm"
            className="h-12 w-12 px-0"
            onClick={() => setRecentOpen(true)}
            aria-label={t("pos:recent.open")}
            title={`${t("pos:recent.open")} (F8)`}
          >
            <History className="h-5 w-5" aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            // Phones are full screen already.
            className="h-12 w-12 px-0 max-md:hidden"
            onClick={() => void setFullScreen(!fullScreen).catch((e) => showError(e, t("pos:fullScreen.failed")))}
            aria-label={t(fullScreen ? "pos:fullScreen.exit" : "pos:fullScreen.enter")}
            title={t(fullScreen ? "pos:fullScreen.exit" : "pos:fullScreen.enter")}
          >
            {fullScreen ? (
              <Minimize2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Maximize2 className="h-5 w-5" aria-hidden="true" />
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-12 w-12 px-0" aria-label={t("pos:menu.label")}>
                <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canReturn && (
                <DropdownMenuItem onSelect={() => startReturn(null)}>
                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                  {t("pos:menu.return")}
                </DropdownMenuItem>
              )}
              {canDiscount && (
                <DropdownMenuItem onSelect={() => setCustomName("")}>
                  <PackagePlus className="h-4 w-4" aria-hidden="true" />
                  {t("pos:menu.custom")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setPriceCheckOpen(true)}>
                <Tag className="h-4 w-4" aria-hidden="true" />
                {t("pos:menu.priceCheck")}
              </DropdownMenuItem>
              {phoneAvailable && (
                <DropdownMenuItem
                  onSelect={() => {
                    setPhoneOpen(true);
                    if (phoneScanner.state.status === "off") void phoneScanner.start();
                  }}
                >
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  {t("pos:menu.phoneScanner")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => setSounds(!sounds)}>
                {sounds ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
                {t(sounds ? "pos:menu.soundsOff" : "pos:menu.soundsOn")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setShortcutsOpen(true)}>
                <Keyboard className="h-4 w-4" aria-hidden="true" />
                {t("pos:menu.shortcuts")} <Kbd className="ms-auto">?</Kbd>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {unknownCode && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-danger-200 bg-danger-50 px-4 py-2.5 text-body text-danger-800"
          >
            <span className="min-w-0 flex-1">{t("pos:noItemWithCode", { code: unknownCode })}</span>
            {canAddItems && (
              <Button size="sm" variant="outline" onClick={() => setNewItem({ sku: unknownCode })}>
                <PackagePlus className="h-4 w-4" aria-hidden="true" />
                {t("pos:addAsNewItem")}
              </Button>
            )}
            <button
              type="button"
              onClick={() => setUnknownCode(null)}
              aria-label={t("common:dismiss")}
              className="rounded p-1 hover:bg-danger-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {error && step === "cart" && (
          <p role="alert" className="rounded-lg bg-danger-50 px-4 py-2.5 text-body text-danger-700">
            {error}
          </p>
        )}

        <ProductBrowser
          ref={browserRef}
          search={debouncedSearch}
          onAdd={addItem}
          onCustom={canDiscount ? (name) => setCustomName(name) : undefined}
          onAddNew={canAddItems ? (defaults) => setNewItem(defaults) : undefined}
        />

        {!wide && (
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex h-14 shrink-0 items-center justify-between gap-3 rounded-lg bg-accent-600 px-5 text-white shadow-popover hover:bg-accent-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-2"
          >
            <span className="text-body font-medium">{t("pos:cart.viewBill", { count: itemCount })}</span>
            <span className="text-headline tabular-nums">{formatMoney(paisa.total)}</span>
          </button>
        )}
      </section>

      {wide ? (
        <aside
          className="flex w-[560px] shrink-0 flex-col overflow-hidden rounded-lg border border-neutral-200 bg-white shadow-card 2xl:w-[640px]"
          aria-label={t("pos:cart.title")}
        >
          {panel}
        </aside>
      ) : (
        <Drawer open={cartOpen} onOpenChange={setCartOpen} title={t("pos:cart.title")} bodyClassName="overflow-hidden p-0">
          {panel}
        </Drawer>
      )}

      <AddItemModal
        open={!!newItem}
        defaults={newItem ?? undefined}
        onClose={() => setNewItem(null)}
        onCreated={(item: Item) => {
          setNewItem(null);
          addItem(item);
        }}
      />
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title={t("pos:clear.title")}
        description={t("pos:clear.description")}
        confirmLabel={t("pos:clear.confirm")}
        tone="danger"
        onConfirm={() => {
          setConfirmClear(false);
          resetSale();
        }}
      />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} hasDrawer={hasNetworkDrawer} />
      <CustomItem
        open={customName !== null}
        defaultName={customName ?? ""}
        onOpenChange={(open) => !open && setCustomName(null)}
        onAdd={addCustom}
      />
      <PhoneScannerDialog open={phoneOpen} onOpenChange={setPhoneOpen} scanner={phoneScanner} />
      <PriceCheck open={priceCheckOpen} onOpenChange={setPriceCheckOpen} onAdd={(item) => addItem(item)} />
      <LooseQty
        item={
          loose && {
            name: loose.item.name,
            price: toRupees(loose.item.salePrice),
            unitName: loose.unitName,
            decimals: loose.decimals,
          }
        }
        onOpenChange={(open) => !open && setLoose(null)}
        onAdd={(line) => loose && putLine(loose.item, null, line.qty, line.unitPrice)}
      />
      <RecentSales open={recentOpen} onOpenChange={setRecentOpen} onOpenBill={openBill} onReturn={startReturn} />
      <PartyFormModal
        open={newCustomer !== null}
        defaultName={newCustomer ?? undefined}
        onOpenChange={(open) => !open && setNewCustomer(null)}
        onSaved={(saved) =>
          setParty({
            id: saved.id,
            name: saved.name,
            phone: saved.phone,
            address: saved.address,
            creditDays: saved.creditDays,
            strn: saved.strn,
            advanceTax: saved.advanceTax,
          })
        }
      />
    </div>
  );
}

function ShortcutsDialog({
  open,
  onOpenChange,
  hasDrawer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hasDrawer: boolean;
}) {
  const { t } = useTranslation("pos");
  const keys: [string, string][] = [
    ["F1", "search"],
    ["F2", "qty"],
    ["F3", "customer"],
    ["F4", "remove"],
    ["F6", "hold"],
    ["F7", "held"],
    ["F8", "recent"],
    ["F9", "pay"],
    ...(hasDrawer ? ([["F10", "drawer"]] as [string, string][]) : []),
    ["↑ ↓ ← →", "move"],
    ["Enter", "enter"],
    ["Esc", "back"],
    ["?", "help"],
  ];
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("shortcuts.title")}>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-2.5">
        {keys.map(([key, action]) => (
          <React.Fragment key={key}>
            <dt>
              <Kbd>{key}</Kbd>
            </dt>
            <dd className="text-body text-neutral-700">{t(`shortcuts.${action}`)}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Modal>
  );
}
