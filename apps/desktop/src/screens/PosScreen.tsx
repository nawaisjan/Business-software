import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Search, Trash2 } from "lucide-react";
import { Button, Input } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import { calculateInvoiceTotals, type CreateSaleInput } from "@business-suite/core/client";
import { PartyPicker, type PickedParty } from "../components/PartyPicker";
import { ReceiptScreen } from "../components/ReceiptScreen";
import type { ReceiptViewProps } from "../components/ReceiptView";
import { useHotkey } from "../lib/use-hotkey";

interface PosLine {
  rowId: string;
  itemId: string;
  sku: string | null;
  name: string;
  qty: number;
  unitPrice: number; // rupees
}

/**
 * A faster, checkout-style flow — same createSale backend as New Sale, different
 * renderer screen (brief Phase 3 item 6). The search bar doubles as a barcode input:
 * a scanner is just a keyboard typing digits fast, followed by Enter, so pressing
 * Enter always tries an exact SKU match first before falling back to name search.
 */
export function PosScreen() {
  const { t } = useTranslation(["pos", "common"]);
  const queryClient = useQueryClient();
  const searchRef = React.useRef<HTMLInputElement>(null);
  const [search, setSearch] = React.useState("");
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [lines, setLines] = React.useState<PosLine[]>([]);
  const [party, setParty] = React.useState<PickedParty | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [amountReceived, setAmountReceived] = React.useState<number | undefined>(undefined);
  const [receipt, setReceipt] = React.useState<ReceiptViewProps | null>(null);

  const { data: onboardingStatus } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });

  const { data: results = [] } = useQuery({
    queryKey: ["items", "pos-search", search],
    queryFn: () => window.api.listItems(search || undefined),
    enabled: searchOpen && search.length > 0,
  });

  const totals = calculateInvoiceTotals(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })));
  const received = amountReceived ?? totals.total;

  const saveMutation = useMutation({
    mutationFn: (input: CreateSaleInput & { amountReceived?: number }) => window.api.createSale(input),
    onSuccess: (sale) => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setReceipt({
        businessName: onboardingStatus?.business.name ?? "",
        invoiceNumber: sale.invoiceNumber,
        date: sale.date,
        partyName: party?.name,
        lines: lines.map((l) => ({ name: l.name, qty: l.qty, unitPrice: l.unitPrice })),
        total: sale.total,
        printerType: onboardingStatus?.business.printerPreference ?? "a4",
      });
    },
  });

  function finishSale() {
    setReceipt(null);
    setLines([]);
    setParty(null);
    setAmountReceived(undefined);
    searchRef.current?.focus();
  }

  function addOrIncrement(item: { id: string; name: string; sku: string | null; salePrice: number }) {
    setError(null);
    setLines((prev) => {
      const existing = prev.find((l) => l.itemId === item.id);
      if (existing) {
        return prev.map((l) => (l.itemId === item.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [...prev, { rowId: crypto.randomUUID(), itemId: item.id, sku: item.sku, name: item.name, qty: 1, unitPrice: toRupees(item.salePrice) }];
    });
    setSearch("");
    setSearchOpen(false);
  }

  async function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || !search.trim()) return;
    e.preventDefault();
    const exact = await window.api.getItemBySku(search.trim());
    if (exact) {
      addOrIncrement({ id: exact.id, name: exact.name, sku: exact.sku, salePrice: exact.salePrice });
    } else {
      setSearchOpen(true);
    }
  }

  function updateQty(rowId: string, qty: number) {
    setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, qty: Math.max(1, qty) } : l)));
  }

  function removeLine(rowId: string) {
    setLines((prev) => prev.filter((l) => l.rowId !== rowId));
  }

  function handleSave() {
    if (lines.length === 0) {
      setError(t("pos:addItemBeforeSaving"));
      return;
    }
    saveMutation.mutate({
      partyId: party?.id ?? null,
      date: Date.now(),
      items: lines.map((l) => ({ itemId: l.itemId, qty: l.qty, unitPrice: l.unitPrice })),
      paymentMode: "cash",
      amountReceived: received,
      channel: "pos",
    });
  }

  // "Save & Print Bill" means print without an extra click — the manual Print
  // button in ReceiptScreen stays available too, e.g. if this first dialog gets
  // dismissed by mistake.
  React.useEffect(() => {
    if (receipt) {
      const timeoutId = setTimeout(() => window.print(), 300);
      return () => clearTimeout(timeoutId);
    }
  }, [receipt]);

  // Matches the F-key hint pattern from the Vyapar POS screen — only bound to
  // actions this screen actually has (no fake shortcuts for features we don't build).
  const notShowingReceipt = !receipt;
  useHotkey(
    "F2",
    () => {
      const last = lines[lines.length - 1];
      if (!last) return;
      const el = document.getElementById(`qty-${last.rowId}`) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    },
    { enabled: notShowingReceipt },
  );
  useHotkey("F4", () => setLines((prev) => prev.slice(0, -1)), { enabled: notShowingReceipt });
  useHotkey("F9", handleSave, { enabled: notShowingReceipt && !saveMutation.isPending });

  if (receipt) {
    return <ReceiptScreen receipt={receipt} onDone={finishSale} />;
  }

  return (
    <div className="flex h-full gap-6">
      <div className="flex flex-1 flex-col gap-4">
        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-5 w-5 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <input
            ref={searchRef}
            autoFocus
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={handleSearchKeyDown}
            onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
            placeholder={t("pos:searchPlaceholder")}
            className="h-14 w-full rounded-lg border border-neutral-300 bg-white ps-11 text-headline text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          />
          {searchOpen && results.length > 0 && (
            <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg">
              {results.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-4 py-3 text-start text-body hover:bg-accent-50"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() =>
                      addOrIncrement({ id: item.id, name: item.name, sku: item.sku, salePrice: item.salePrice })
                    }
                  >
                    <span>
                      {item.name} {item.sku && <span className="text-caption text-neutral-400">({item.sku})</span>}
                    </span>
                    <span className="text-caption text-neutral-500">{t("pos:stockCount", { count: item.currentStock })}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex-1 overflow-y-auto rounded-lg border border-neutral-200 bg-white">
          <table className="w-full text-body">
            <thead className="border-b border-neutral-200 bg-neutral-50 text-caption text-neutral-500">
              <tr>
                <th className="px-4 py-2 text-start">{t("pos:itemHeader")}</th>
                <th className="px-4 py-2 text-end">{t("pos:qtyRemoveLastHeader")}</th>
                <th className="px-4 py-2 text-end">{t("pos:priceHeader")}</th>
                <th className="px-4 py-2 text-end">{t("common:total")}</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.rowId} className="border-b border-neutral-100 last:border-0">
                  <td className="px-4 py-2 text-neutral-900">{line.name}</td>
                  <td className="px-4 py-2 text-end">
                    <input
                      id={`qty-${line.rowId}`}
                      type="number"
                      min={1}
                      value={line.qty}
                      onChange={(e) => updateQty(line.rowId, Number(e.target.value) || 1)}
                      className="w-16 rounded border border-neutral-300 px-2 py-1 text-end"
                      aria-label={t("pos:quantityFor", { name: line.name })}
                    />
                  </td>
                  <td className="px-4 py-2 text-end text-neutral-700">{formatMoney(line.unitPrice * 100)}</td>
                  <td className="px-4 py-2 text-end font-medium text-neutral-900">
                    {formatMoney(line.qty * line.unitPrice * 100)}
                  </td>
                  <td className="px-2 py-2 text-center">
                    <button
                      type="button"
                      aria-label={t("pos:removeItem", { name: line.name })}
                      onClick={() => removeLine(line.rowId)}
                      className="rounded p-1 text-danger-500 hover:bg-danger-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lines.length === 0 && (
            <p className="p-8 text-center text-body text-neutral-400">{t("pos:emptyState")}</p>
          )}
        </div>
      </div>

      <div className="flex w-80 shrink-0 flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-5">
        <PartyPicker label={t("pos:customer")} noneLabel={t("common:walkInCustomer")} value={party} onChange={setParty} />

        <div className="flex flex-col gap-1 border-t border-neutral-200 pt-4">
          <div className="flex justify-between text-body text-neutral-500">
            <span>{t("pos:itemsLabel")}</span>
            <span>{lines.reduce((sum, l) => sum + l.qty, 0)}</span>
          </div>
          <div className="flex justify-between text-display text-neutral-900">
            <span>{t("common:total")}</span>
            <span>{formatMoney(totals.total * 100)}</span>
          </div>
        </div>

        <Input
          label={t("pos:amountReceived")}
          type="number"
          min={0}
          step="0.01"
          value={amountReceived ?? totals.total}
          onChange={(e) => setAmountReceived(Number(e.target.value) || 0)}
        />

        {error && (
          <p role="alert" aria-live="polite" className="text-caption text-danger-600">
            {error}
          </p>
        )}

        <Button size="lg" onClick={handleSave} isLoading={saveMutation.isPending} className="mt-auto">
          {t("pos:savePrintBill")} <span className="text-caption opacity-75">[F9]</span>
        </Button>
      </div>
    </div>
  );
}
