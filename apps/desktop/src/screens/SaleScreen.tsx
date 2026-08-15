import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Search, Trash2, ChevronDown, ChevronUp, MessageCircle } from "lucide-react";
import { Button, Input, Card } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import { calculateInvoiceTotals, type CreateSaleInput } from "@business-suite/core";

interface LineItem {
  rowId: string;
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number; // rupees
}

const WALKIN_LABEL = "Walk-in Customer";

function ItemPicker({ onSelect }: { onSelect: (item: { id: string; name: string; salePrice: number }) => void }) {
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState(false);

  const { data: results = [] } = useQuery({
    queryKey: ["items", "sale-picker", search],
    queryFn: () => window.api.listItems(search || undefined),
    enabled: open,
  });

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
        <Input
          placeholder="Search an item to add..."
          className="ps-9"
          value={search}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value);
            setOpen(true);
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
      </div>
      {open && results.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg">
          {results.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="flex w-full items-center justify-between px-3 py-2 text-start text-body hover:bg-accent-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onSelect({ id: item.id, name: item.name, salePrice: toRupees(item.salePrice) });
                  setSearch("");
                  setOpen(false);
                }}
              >
                <span>{item.name}</span>
                <span className="text-caption text-neutral-500">Stock: {item.currentStock}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PartyPicker({
  value,
  onChange,
}: {
  value: { id: string; name: string } | null;
  onChange: (party: { id: string; name: string } | null) => void;
}) {
  const [search, setSearch] = React.useState("");
  const [open, setOpen] = React.useState(false);

  const { data: results = [] } = useQuery({
    queryKey: ["parties", "sale-picker", search],
    queryFn: () => window.api.listParties(search || undefined),
    enabled: open,
  });

  return (
    <div className="relative max-w-sm">
      <Input
        label="Customer"
        placeholder={WALKIN_LABEL}
        value={open ? search : (value?.name ?? "")}
        onFocus={() => {
          setOpen(true);
          setSearch("");
        }}
        onChange={(e) => setSearch(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg">
          <li>
            <button
              type="button"
              className="w-full px-3 py-2 text-start text-body text-neutral-700 hover:bg-accent-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {WALKIN_LABEL}
            </button>
          </li>
          {results.map((party) => (
            <li key={party.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start text-body hover:bg-accent-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({ id: party.id, name: party.name });
                  setOpen(false);
                }}
              >
                {party.name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function SaleScreen() {
  const queryClient = useQueryClient();
  const [party, setParty] = React.useState<{ id: string; name: string } | null>(null);
  const [lines, setLines] = React.useState<LineItem[]>([]);
  const [itemsError, setItemsError] = React.useState<string | null>(null);
  const [moreOpen, setMoreOpen] = React.useState(false);
  const [discountPercent, setDiscountPercent] = React.useState<number | undefined>(undefined);
  const [taxPercent, setTaxPercent] = React.useState<number | undefined>(undefined);
  const [notes, setNotes] = React.useState("");
  const [receivedNow, setReceivedNow] = React.useState(true);

  const totals = calculateInvoiceTotals(
    lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })),
    { percent: discountPercent },
    { percent: taxPercent },
  );

  const saveMutation = useMutation({
    mutationFn: (input: CreateSaleInput & { amountReceived?: number }) => window.api.createSale(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items"] });
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setLines([]);
      setParty(null);
      setDiscountPercent(undefined);
      setTaxPercent(undefined);
      setNotes("");
    },
  });

  function addLine(item: { id: string; name: string; salePrice: number }) {
    setItemsError(null);
    setLines((prev) => [
      ...prev,
      { rowId: crypto.randomUUID(), itemId: item.id, name: item.name, qty: 1, unitPrice: item.salePrice },
    ]);
  }

  function updateLine(rowId: string, patch: Partial<LineItem>) {
    setLines((prev) => prev.map((l) => (l.rowId === rowId ? { ...l, ...patch } : l)));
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
    };
  }

  function handleSave() {
    if (lines.length === 0) {
      setItemsError("Add at least one item before saving.");
      return;
    }
    saveMutation.mutate(buildSaleInput());
  }

  async function handleWhatsAppShare() {
    if (lines.length === 0) {
      setItemsError("Add at least one item before sharing.");
      return;
    }
    const itemLines = lines.map((l) => `${l.name} x${l.qty} — ${formatMoney(l.qty * l.unitPrice * 100)}`);
    const message = [
      `Invoice for ${party?.name ?? WALKIN_LABEL}`,
      ...itemLines,
      `Total: ${formatMoney(totals.total * 100)}`,
    ].join("\n");
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`;
    await window.api.openExternal(url);
  }

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">New Sale</h1>

      <Card className="flex flex-col gap-4">
        <PartyPicker value={party} onChange={setParty} />

        <div className="flex flex-col gap-2">
          {lines.map((line) => (
            <div key={line.rowId} className="flex items-center gap-3 rounded border border-neutral-200 p-3">
              <span className="flex-1 text-body text-neutral-900">{line.name}</span>
              <Input
                type="number"
                min={1}
                value={line.qty}
                onChange={(e) => updateLine(line.rowId, { qty: Number(e.target.value) || 1 })}
                className="w-20"
                aria-label={`Quantity for ${line.name}`}
              />
              <Input
                type="number"
                min={0}
                step="0.01"
                value={line.unitPrice}
                onChange={(e) => updateLine(line.rowId, { unitPrice: Number(e.target.value) || 0 })}
                className="w-28"
                aria-label={`Unit price for ${line.name}`}
              />
              <span className="w-28 text-end text-body font-medium text-neutral-900">
                {formatMoney(line.qty * line.unitPrice * 100)}
              </span>
              <Button variant="ghost" size="icon" aria-label={`Remove ${line.name}`} onClick={() => removeLine(line.rowId)}>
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
          More options
          {moreOpen ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
        </button>

        {moreOpen && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Input
              label="Discount %"
              type="number"
              min={0}
              max={100}
              value={discountPercent ?? ""}
              onChange={(e) => setDiscountPercent(e.target.value === "" ? undefined : Number(e.target.value))}
            />
            <Input
              label="Tax %"
              type="number"
              min={0}
              max={100}
              value={taxPercent ?? ""}
              onChange={(e) => setTaxPercent(e.target.value === "" ? undefined : Number(e.target.value))}
            />
            <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        )}

        <div className="flex flex-col items-end gap-1 border-t border-neutral-200 pt-4">
          <div className="flex w-full max-w-xs justify-between text-body text-neutral-500">
            <span>Subtotal</span>
            <span>{formatMoney(totals.subtotal * 100)}</span>
          </div>
          {totals.discountAmount > 0 && (
            <div className="flex w-full max-w-xs justify-between text-body text-neutral-500">
              <span>Discount</span>
              <span>-{formatMoney(totals.discountAmount * 100)}</span>
            </div>
          )}
          {totals.taxAmount > 0 && (
            <div className="flex w-full max-w-xs justify-between text-body text-neutral-500">
              <span>Tax</span>
              <span>{formatMoney(totals.taxAmount * 100)}</span>
            </div>
          )}
          <div className="flex w-full max-w-xs justify-between text-headline text-neutral-900">
            <span>Total</span>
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
          Payment received now (cash)
        </label>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={handleWhatsAppShare}>
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            WhatsApp Share
          </Button>
          <Button onClick={handleSave} isLoading={saveMutation.isPending}>
            Save Sale
          </Button>
        </div>
      </Card>
    </div>
  );
}
