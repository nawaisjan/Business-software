import * as React from "react";
import { useTranslation } from "react-i18next";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, Percent, ScanLine, Trash2, Truck, X } from "lucide-react";
import { QtyStepper } from "../../components/QtyStepper";
import { Button, EmptyState, Kbd, cn } from "@business-suite/ui";
import { formatMoney, toPaisa } from "@business-suite/types";
import { useItemList } from "../../lib/item-lists";
import { LinePackSwitch, linePacksOf, useItemPacks, type LinePack } from "../../lib/line-packs";
import { pricedPerPack, type BillProfit } from "@business-suite/core/client";
import { BillProfitRow } from "../../components/BillTotals";
import { LineCostTip, useCostTip } from "../../components/LineCostTip";
import { useSellHereItems } from "./ProductBrowser";
import { BillChargesField, NO_CHARGES, type BillChargesValue } from "../../components/BillFields";

export interface PosLine {
  rowId: string;
  itemId: string;
  sku: string | null;
  name: string;
  qty: number;
  /** Rupees: what this bill charges. */
  unitPrice: number;
  /** Rupees: the item's price when it was added (lines from before this field: same as unitPrice). */
  listPrice?: number;
  /** Paisa: cost per unit, when this user may see costs (for the "below cost" warning). */
  cost?: number | null;
  /** The item's sales tax type (null = the shop's default; lines from before: unknown, the default). */
  taxTypeId?: string | null;
  /** The item's own unit (names the base choice in the pack switch). */
  unitId?: string | null;
  /** Sold in a pack (a carton scanned): qty counts packs, unitPrice stays per base unit. */
  pack?: { packingId: string; name: string; factor: number } | null;
  /** A custom line: something not in the item list, at a typed price (itemId is empty; saved as the shop's "Other item"). */
  custom?: boolean;
}

/** The line's quantity in the item's base unit (what leaves the shelf). */
export const baseQty = (line: PosLine) => line.qty * (line.pack?.factor ?? 1);
/** Paisa, before discount and tax: a carton line at its carton price (as the bill is saved). */
const lineAmount = (line: PosLine) => {
  const priced = pricedPerPack(baseQty(line), line.unitPrice, line.pack?.factor ?? 1);
  return priced.qty * priced.unitPrice;
};

/** A bill discount as typed: Rs off, or % off. */
export interface BillDiscount {
  kind: "flat" | "percent";
  value: number;
}

/** Why a bill discount can't be used, or null. */
export function discountProblem(discount: BillDiscount | null, subtotalPaisa: number): "tooBig" | null {
  if (!discount) return null;
  if (discount.kind === "percent") return discount.value > 100 ? "tooBig" : null;
  return toPaisa(discount.value) > subtotalPaisa ? "tooBig" : null;
}

/** The bill: lines (select one to change it), discount, totals and Pay. */
export function PosCart({
  lines,
  selectedRowId,
  onSelect,
  flash,
  onQty,
  onPrice,
  onPack,
  onRemove,
  canDiscount,
  discount,
  onDiscount,
  charges,
  onCharges,
  totals,
  taxMode,
  profit,
  onPay,
  header,
}: {
  lines: PosLine[];
  selectedRowId: string | null;
  onSelect: (rowId: string | null) => void;
  /** The line just added to (its row flashes); n changes on every add. */
  flash: { rowId: string; n: number } | null;
  onQty: (rowId: string, qty: number) => void;
  onPrice: (rowId: string, price: number) => void;
  onPack: (rowId: string, pack: PosLine["pack"]) => void;
  onRemove: (rowId: string) => void;
  canDiscount: boolean;
  discount: BillDiscount | null;
  onDiscount: (discount: BillDiscount | null) => void;
  /** Delivery, packing…; null = none added. */
  charges: BillChargesValue | null;
  onCharges: (charges: BillChargesValue | null) => void;
  /** Paisa. */
  totals: {
    subtotal: number;
    discountAmount: number;
    taxAmount: number;
    furtherTax?: number;
    charges: number;
    advanceTax?: number;
    total: number;
  };
  /** How the bill charges sales tax (none: the shop doesn't). */
  taxMode?: { pricesIncludeTax: boolean };
  /** The owner's profit line (Settings → Bills); null when hidden. */
  profit?: BillProfit | null;
  onPay: () => void;
  /** Customer, held bills, drawer: above the lines. */
  header: React.ReactNode;
}) {
  const { t } = useTranslation(["pos", "common"]);
  const listRef = React.useRef<HTMLUListElement>(null);
  const itemCount = lines.reduce((n, l) => n + l.qty, 0);
  const problem = discountProblem(discount, totals.subtotal);
  // Warn-only: what this bill takes of each item vs what this branch has (services have no stock).
  const { data: items } = useSellHereItems();
  // Each line's units (its own and its packs); the Unit column shows only when a line has a choice.
  const { data: units = [] } = useItemList("units");
  const allPacks = useItemPacks();
  const packsOf = new Map(
    lines.map((l) => [l.rowId, linePacksOf(l.itemId, units.find((u) => u.id === l.unitId)?.name ?? null, allPacks)]),
  );
  const showUnit = [...packsOf.values()].some((p) => p.length > 1);
  const stockOf = new Map(items?.filter((i) => !i.isService).map((i) => [i.id, i.currentStock]));
  const taking = new Map<string, number>();
  for (const l of lines) taking.set(l.itemId, (taking.get(l.itemId) ?? 0) + baseQty(l));

  // Keep the line just scanned in view.
  React.useEffect(() => {
    if (flash) listRef.current?.querySelector(`[data-row="${flash.rowId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [flash]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 border-b border-neutral-200 px-4 py-3">{header}</div>

      {lines.length === 0 ? (
        <EmptyState
          compact
          icon={ScanLine}
          title={t("pos:cart.emptyTitle")}
          description={t("pos:cart.emptyHint")}
          className="flex-1 justify-center"
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            aria-hidden="true"
            className={cn(
              LINE_ROW,
              "border-b border-neutral-200 bg-neutral-50 py-2 text-micro font-semibold uppercase tracking-wide text-neutral-500 max-md:hidden",
            )}
          >
            <span className="flex-1">{t("pos:cart.item")}</span>
            {showUnit && <span className={UNIT_COL}>{t("pos:cart.unit")}</span>}
            <span className={cn(PRICE_COL, "text-end")}>{t("pos:cart.price")}</span>
            <span className={cn(QTY_COL, "text-center")}>{t("pos:cart.qty")}</span>
            <span className={cn(TOTAL_COL, "text-end")}>{t("common:total")}</span>
            <span className={REMOVE_COL} />
          </div>
          <ul
            ref={listRef}
            className="min-h-0 flex-1 divide-y divide-neutral-100 overflow-y-auto"
            aria-label={t("pos:cart.label")}
          >
            {lines.map((line) => (
              <CartLine
                key={line.rowId}
                line={line}
                selected={line.rowId === selectedRowId}
                flashN={flash?.rowId === line.rowId ? flash.n : 0}
                onSelect={() => onSelect(line.rowId === selectedRowId ? null : line.rowId)}
                onQty={(qty) => onQty(line.rowId, qty)}
                onPrice={(price) => onPrice(line.rowId, price)}
                onPack={(pack) => onPack(line.rowId, pack)}
                onRemove={() => onRemove(line.rowId)}
                canDiscount={canDiscount}
                shortBy={stockOf.has(line.itemId) ? (taking.get(line.itemId) ?? 0) - stockOf.get(line.itemId)! : 0}
                inStock={stockOf.get(line.itemId) ?? 0}
                packs={packsOf.get(line.rowId)!}
                showUnit={showUnit}
              />
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-2 border-t border-neutral-200 bg-neutral-50/70 p-4">
        {(totals.discountAmount > 0 || discount || charges || !!totals.furtherTax || !!totals.advanceTax) && (
          <Row label={t("pos:cart.subtotal")} value={formatMoney(totals.subtotal)} />
        )}
        {canDiscount && lines.length > 0 && discount && (
          <DiscountRow discount={discount} onChange={onDiscount} amount={totals.discountAmount} problem={problem} />
        )}
        {lines.length > 0 && charges && <ChargesRow charges={charges} onChange={onCharges} amount={totals.charges} />}
        {lines.length > 0 && ((canDiscount && !discount) || !charges) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {canDiscount && !discount && (
              <AddLink icon={Percent} focus={DISCOUNT_INPUT} onClick={() => onDiscount({ kind: "flat", value: 0 })}>
                {t("pos:cart.addDiscount")}
              </AddLink>
            )}
            {!charges && (
              <AddLink icon={Truck} focus={CHARGE_INPUT} onClick={() => onCharges(NO_CHARGES)}>
                {t("pos:cart.addCharge")}
              </AddLink>
            )}
          </div>
        )}
        {taxMode && !taxMode.pricesIncludeTax && totals.taxAmount > 0 && (
          <Row label={t("common:salesTax")} value={formatMoney(totals.taxAmount)} />
        )}
        {!!totals.furtherTax && <Row label={t("common:furtherTax")} value={formatMoney(totals.furtherTax)} />}
        {!!totals.advanceTax && <Row label={t("common:advanceTax")} value={formatMoney(totals.advanceTax)} />}
        <div className="flex items-baseline justify-between gap-3 pt-1">
          <span className="text-body text-neutral-600">
            {t("common:total")}{" "}
            <span className="text-caption text-neutral-400">· {t("pos:cart.items", { count: itemCount })}</span>
          </span>
          <span className="text-display tabular-nums text-neutral-900">{formatMoney(totals.total)}</span>
        </div>
        {taxMode?.pricesIncludeTax && totals.taxAmount > 0 && (
          <p className="-mt-1 text-end text-caption text-neutral-500">
            {t("common:includesSalesTax", { amount: formatMoney(totals.taxAmount) })}
          </p>
        )}
        {profit && <BillProfitRow profit={profit} className="max-w-none" />}
        <Button size="lg" className="mt-1 h-14 w-full text-headline" onClick={onPay} disabled={!lines.length || !!problem}>
          {t("pos:cart.pay", { amount: formatMoney(totals.total) })}
          <Kbd className="border-white/30 bg-white/15 text-white">F9</Kbd>
        </Button>
      </div>
    </div>
  );
}

function Row({ label, value, className }: { label: React.ReactNode; value: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 text-body text-neutral-600", className)}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function CartLine({
  line,
  selected,
  flashN,
  onSelect,
  onQty,
  onPrice,
  onPack,
  onRemove,
  canDiscount,
  shortBy,
  inStock,
  packs,
  showUnit,
}: {
  line: PosLine;
  selected: boolean;
  flashN: number;
  onSelect: () => void;
  onQty: (qty: number) => void;
  onPrice: (price: number) => void;
  onPack: (pack: PosLine["pack"]) => void;
  onRemove: () => void;
  canDiscount: boolean;
  /** Base units this bill takes beyond the branch's stock (0 or less: enough). */
  shortBy: number;
  inStock: number;
  /** The line's units (its own and its packs); fewer than two = no choice. */
  packs: LinePack[];
  /** The bill has a Unit column (some line has packs): keep this line's cell, empty or not. */
  showUnit: boolean;
}) {
  const { t } = useTranslation(["pos", "common"]);
  const listPrice = line.listPrice ?? line.unitPrice;
  const changed = line.unitPrice !== listPrice;
  const belowCost = line.cost != null && toPaisa(line.unitPrice) < line.cost;
  const factor = line.pack?.factor ?? 1;
  const showCostTip = useCostTip("pos");
  const lineCost = { cost: line.cost, factor, baseQty: baseQty(line), amount: lineAmount(line) };

  return (
    <li
      data-row={line.rowId}
      className={cn(LINE_ROW, "relative py-1.5 hover:bg-neutral-50/70", selected && "bg-accent-50/60 hover:bg-accent-50/60")}
    >
      {/* Remounted on every add, so the highlight plays again. */}
      {flashN > 0 && (
        <span
          key={flashN}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-accent-100 opacity-0 motion-safe:animate-flash"
        />
      )}
      {/* Selecting a line points F2 / F4 at it. */}
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        title={line.name}
        className="relative flex min-w-0 flex-1 items-center gap-1.5 rounded text-start max-md:order-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        <span className="line-clamp-2 break-words text-body font-medium leading-5 text-neutral-900">
          {line.custom && <span className="font-normal text-neutral-500">{t("pos:custom.tag")} · </span>}
          {line.name}
          {line.pack && packs.length < 2 && (
            <span className="font-normal text-neutral-500">
              {" "}
              · {line.pack.name} ×{line.pack.factor}
            </span>
          )}
        </span>
        {shortBy > 0 && (
          <span
            role="img"
            aria-label={inStock > 0 ? t("pos:cart.onlyInStock", { count: inStock }) : t("pos:cart.noneInStock")}
            title={inStock > 0 ? t("pos:cart.onlyInStock", { count: inStock }) : t("pos:cart.noneInStock")}
            className="shrink-0 text-danger-600"
          >
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        )}
        {showCostTip && (
          <span className="inline-flex shrink-0">
            <LineCostTip name={line.name} interactive={false} {...lineCost} />
          </span>
        )}
      </button>
      {showUnit && (
        <span className={cn(UNIT_COL, PHONE_LINE_2, "relative")}>
          <LinePackSwitch
            compact
            line={{ qty: line.qty, displayQty: line.qty, packs, packingId: line.pack?.packingId ?? null }}
            itemName={line.name}
            onChange={(packingId) => {
              const pack = packs.find((p) => p.packingId && p.packingId === packingId);
              onPack(pack?.packingId ? { packingId: pack.packingId, name: pack.name ?? "", factor: pack.factor } : null);
            }}
          />
        </span>
      )}
      {/* The price of what the line is sold in (a carton's price for a carton line), kept per single unit. */}
      <span className={cn(PRICE_COL, PHONE_LINE_2, "relative text-end")}>
        {canDiscount ? (
          <input
            type="number"
            min={0}
            step="any"
            value={Math.round(line.unitPrice * factor * 100) / 100}
            onChange={(e) => onPrice(Math.max(0, Number(e.target.value) || 0) / factor)}
            onWheel={(e) => e.currentTarget.blur()}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={t("pos:cart.priceFor", { name: line.name })}
            aria-invalid={belowCost}
            title={belowCost ? t("pos:cart.belowCost") : changed ? formatMoney(toPaisa(listPrice * factor)) : undefined}
            className={cn(
              "h-8 w-full rounded-md border bg-white px-1.5 text-end text-body tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:h-10",
              belowCost ? "border-warning-500 text-warning-800" : "border-neutral-300",
            )}
          />
        ) : (
          <span className="text-body tabular-nums text-neutral-700">{formatMoney(toPaisa(line.unitPrice * factor))}</span>
        )}
      </span>
      <QtyStepper
        compact
        className={cn(QTY_COL, PHONE_LINE_2, "relative justify-between")}
        id={`qty-${line.rowId}`}
        value={line.qty}
        onChange={onQty}
        labels={{
          qty: t("pos:quantityFor", { name: line.name }),
          less: t("pos:cart.less", { name: line.name }),
          more: t("pos:cart.more", { name: line.name }),
        }}
      />
      <span className={cn(TOTAL_COL, "relative text-end text-body font-semibold tabular-nums text-neutral-900")}>
        {formatMoney(lineAmount(line))}
      </span>
      <span aria-hidden="true" className="hidden h-0 basis-full max-md:order-3 max-md:block" />
      <button
        type="button"
        onClick={onRemove}
        aria-label={t("pos:cart.removeLine", { name: line.name })}
        title={t("pos:cart.remove")}
        className={cn(
          REMOVE_COL,
          PHONE_LINE_2,
          "relative flex h-8 items-center justify-center rounded-lg text-neutral-400 hover:bg-danger-50 hover:text-danger-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:h-10",
        )}
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * The bill's columns: the header and every line share these, so they line up like a table.
 * Phones are too narrow for the columns, so the cells wrap under the name.
 */
const LINE_ROW = "flex items-center gap-2 px-4 max-md:flex-wrap";
/** Phones: the line's editing cells, on a second line under the name and total. */
const PHONE_LINE_2 = "max-md:order-4";
const UNIT_COL = "w-[5.5rem] shrink-0 max-md:w-20";
const PRICE_COL = "w-[4.5rem] shrink-0";
const QTY_COL = "w-[5.75rem] shrink-0 max-md:w-auto";
const TOTAL_COL = "w-[5.75rem] shrink-0 truncate max-md:order-2 max-md:w-auto";
const REMOVE_COL = "w-7 shrink-0 max-md:ms-auto max-md:w-10";

const DISCOUNT_INPUT = "pos-discount";
const CHARGE_INPUT = "pos-charge";

/** "Add discount" / "Add charge" under the lines: adds the row, then puts the cursor in it. */
function AddLink({
  icon: Icon,
  focus,
  onClick,
  children,
}: {
  icon: LucideIcon;
  focus: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        onClick();
        requestAnimationFrame(() => document.getElementById(focus)?.focus());
      }}
      className="flex items-center gap-1.5 rounded text-caption font-medium text-accent-700 hover:text-accent-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {children}
    </button>
  );
}

/** Extra charges (delivery, packing): name and amount, added on top of the goods. */
function ChargesRow({
  charges,
  onChange,
  amount,
}: {
  charges: BillChargesValue;
  onChange: (charges: BillChargesValue | null) => void;
  amount: number;
}) {
  const { t } = useTranslation(["pos", "sales"]);
  return (
    <div className="flex items-center justify-between gap-2 text-body text-neutral-600">
      <span className="flex items-center gap-1">
        <BillChargesField id={CHARGE_INPUT} value={charges} onChange={onChange} placeholder={t("sales:chargesExample")} />
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label={t("pos:cart.removeCharge")}
          className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </span>
      <span className="tabular-nums">{amount > 0 ? `+${formatMoney(amount)}` : formatMoney(0)}</span>
    </div>
  );
}

/** Bill discount in Rs or %, once added. */
function DiscountRow({
  discount,
  onChange,
  amount,
  problem,
}: {
  discount: BillDiscount;
  onChange: (discount: BillDiscount | null) => void;
  amount: number;
  problem: "tooBig" | null;
}) {
  const { t } = useTranslation("pos");
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2 text-body text-neutral-600">
        <span className="flex items-center gap-2">
          {t("cart.discount")}
          <span
            className="flex rounded-md border border-neutral-300 bg-white p-0.5 text-caption"
            role="group"
            aria-label={t("cart.discountKind")}
          >
            {(["flat", "percent"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={discount.kind === kind}
                onClick={() => onChange({ kind, value: discount.value })}
                className={cn(
                  "rounded px-2 py-0.5",
                  discount.kind === kind ? "bg-neutral-900 text-white" : "text-neutral-600 hover:bg-neutral-100",
                )}
              >
                {kind === "flat" ? t("cart.rs") : "%"}
              </button>
            ))}
          </span>
          <input
            id={DISCOUNT_INPUT}
            type="number"
            min={0}
            step="any"
            value={discount.value || ""}
            placeholder="0"
            onChange={(e) => onChange({ kind: discount.kind, value: Math.max(0, Number(e.target.value) || 0) })}
            onWheel={(e) => e.currentTarget.blur()}
            aria-label={t("cart.discountAmount")}
            aria-invalid={!!problem}
            className={cn(
              "h-8 w-20 rounded-md border px-2 text-end text-body tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
              problem ? "border-danger-400" : "border-neutral-300",
            )}
          />
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label={t("cart.removeDiscount")}
            className="rounded p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
        <span className="tabular-nums text-success-700">{amount > 0 ? `−${formatMoney(amount)}` : formatMoney(0)}</span>
      </div>
      {problem && (
        <p role="alert" className="text-caption text-danger-600">
          {t("cart.discountTooBig")}
        </p>
      )}
    </div>
  );
}
