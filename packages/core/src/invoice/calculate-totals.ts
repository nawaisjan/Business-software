import { toPaisa, type Paisa, type TaxKind } from "@business-suite/types";
import { billShares } from "../returns/line-share";

/** The tax a bill line uses: copied onto the line when the bill is saved. */
export interface TaxRule {
  /** Hundredths of a percent: 1800 = 18%. */
  rate: number;
  kind: TaxKind;
}

export interface InvoiceLineItem {
  qty: number;
  /** Paisa. */
  unitPrice: Paisa | number;
  /** No rule (or a shop without sales tax): no tax on this line. */
  tax?: TaxRule | null;
  /** The line's own discount, taken off before the bill discount is shared out. */
  discount?: InvoiceDiscount;
}

export interface InvoiceDiscount {
  /** 0-100. Ignored if flatAmount is provided. */
  percent?: number;
  flatAmount?: Paisa | number;
}

/**
 * Taxes added for who the customer is (plans/research/fbr-integration.md), hundredths of a percent;
 * leave out (or 0) when they don't apply to this bill.
 */
export interface InvoiceExtraTaxes {
  /** Further tax (s.3(1A)) on each taxed line's value: a customer without an STRN. Needs sales tax on. */
  furtherTaxRate?: number;
  /** Advance income tax (s.236H) on the goods total with its taxes: a customer switched on for it. */
  advanceTaxRate?: number;
}

/**
 * Which extra taxes a bill gets: further tax for a customer without an STRN (only while the shop
 * charges sales tax; a walk-in bill gets none), advance tax for a customer switched on for it.
 * The same rule on the screens (live totals) and in core (the saved bill).
 */
export function extraTaxRates(
  shop: { salesTaxEnabled: boolean; furtherTaxRate: number; advanceTaxRate: number },
  customer: { strn?: string | null; advanceTax?: boolean } | null | undefined,
): InvoiceExtraTaxes {
  if (!customer) return {};
  return {
    furtherTaxRate: shop.salesTaxEnabled && !customer.strn?.trim() ? shop.furtherTaxRate : 0,
    advanceTaxRate: customer.advanceTax ? shop.advanceTaxRate : 0,
  };
}

/** How the shop charges sales tax; leave out when it doesn't (plans/research/sales-tax.md). */
export interface InvoiceTaxMode {
  /** True: line prices already include the tax. False: the tax is added on top. */
  pricesIncludeTax: boolean;
}

export interface LineTotals {
  /** The line's own discount. */
  itemDiscount: Paisa;
  /** qty × unit price, less the line's own discount. */
  lineTotal: Paisa;
  /** This line's share of the bill discount. */
  discount: Paisa;
  /** Value of the goods without the tax (what the tax is worked out on). */
  taxable: Paisa;
  /** Sales tax the shop charges on this line (0 for paid-before and exempt goods). */
  tax: Paisa;
  /** Further tax on this line (taxed goods, customer without an STRN). */
  furtherTax: Paisa;
  /** What the customer pays for this line: taxable + tax + further tax. */
  amount: Paisa;
}

export interface InvoiceTotals {
  /** The lines added up, after their own discounts. */
  subtotal: Paisa;
  /** The bill discount only. */
  discountAmount: Paisa;
  /** Sales tax on the bill: inside the total when prices include tax, added to it otherwise. */
  taxAmount: Paisa;
  /** Extra charges (delivery, packing) on top of the goods: not discounted, not taxed. */
  charges: Paisa;
  /** Further tax on the bill (sum of the lines'). */
  furtherTax: Paisa;
  /** Advance income tax (s.236H) added on the goods total with its taxes (not on charges). */
  advanceTax: Paisa;
  total: Paisa;
  /** Per line, in the order given. */
  lines: LineTotals[];
}

/** A typed discount (rupees) for calculateInvoiceTotals (paisa). */
export function discountInPaisa(d: { discountPercent?: number; discountFlat?: number }): InvoiceDiscount {
  return { percent: d.discountPercent, flatAmount: d.discountFlat != null ? toPaisa(d.discountFlat) : undefined };
}

/** What a discount takes off `amount` (paisa), never more than all of it. */
function discountOn(amount: number, discount?: InvoiceDiscount): number {
  const off = discount?.flatAmount ?? (amount * (discount?.percent ?? 0)) / 100;
  return Math.min(Math.round(off), amount);
}

/**
 * Pure function — no DB, no framework. Used identically by the Sale and POS screens (live
 * preview) and by core when it saves the bill, so they can never disagree on a total.
 *
 * Tax is worked out per line on its value after the bill discount (spread over the lines by
 * their share, whole paisa that add up exactly), rounded per line, so the lines always add
 * up to the total. With tax-inclusive prices the line keeps its price and the tax is the
 * part of it above price ÷ (1 + rate). Further tax is added on top of a taxed line's value (also
 * with tax-inclusive prices: it is never inside the shelf price); advance tax on the goods total.
 */
export function calculateInvoiceTotals(
  lineItems: InvoiceLineItem[],
  discount?: InvoiceDiscount,
  taxMode?: InvoiceTaxMode,
  /** Paisa; extra charges added after the lines (delivery, packing). */
  charges = 0,
  extra?: InvoiceExtraTaxes,
): InvoiceTotals {
  const gross = lineItems.map((line) => Math.round(line.qty * line.unitPrice));
  const itemDiscounts = lineItems.map((line, i) => discountOn(gross[i]!, line.discount));
  const lineTotals = gross.map((g, i) => g - itemDiscounts[i]!);
  const subtotal = lineTotals.reduce((sum, l) => sum + l, 0);
  const discountAmount = discountOn(subtotal, discount);
  const discounts = billShares(lineTotals, subtotal, discountAmount);

  const lines = lineItems.map((line, i): LineTotals => {
    const afterDiscount = lineTotals[i]! - discounts[i]!;
    const rate = taxMode && line.tax?.kind === "charged" ? line.tax.rate : 0;
    let taxable = afterDiscount;
    let tax = 0;
    if (rate > 0 && taxMode!.pricesIncludeTax) {
      taxable = Math.round((afterDiscount * 10000) / (10000 + rate));
      tax = afterDiscount - taxable;
    } else if (rate > 0) {
      tax = Math.round((afterDiscount * rate) / 10000);
    }
    const furtherRate = rate > 0 ? (extra?.furtherTaxRate ?? 0) : 0;
    const furtherTax = furtherRate > 0 ? Math.round((taxable * furtherRate) / 10000) : 0;
    return {
      itemDiscount: itemDiscounts[i]!,
      lineTotal: lineTotals[i]!,
      discount: discounts[i]!,
      taxable,
      tax,
      furtherTax,
      amount: taxable + tax + furtherTax,
    } as LineTotals;
  });

  const taxAmount = lines.reduce((sum, l) => sum + l.tax, 0);
  const furtherTax = lines.reduce((sum, l) => sum + l.furtherTax, 0);
  const goods = lines.reduce((sum, l) => sum + l.amount, 0);
  const advanceTax = extra?.advanceTaxRate ? Math.round((goods * extra.advanceTaxRate) / 10000) : 0;
  const extraCharges = Math.max(0, Math.round(charges));

  return {
    subtotal: subtotal as Paisa,
    discountAmount: discountAmount as Paisa,
    taxAmount: taxAmount as Paisa,
    charges: extraCharges as Paisa,
    furtherTax: furtherTax as Paisa,
    advanceTax: advanceTax as Paisa,
    total: (goods + extraCharges + advanceTax) as Paisa,
    lines,
  };
}

export interface BillProfit {
  /** Paisa: what the lines bring in (after discount, without sales tax) minus what they cost. */
  profit: Paisa;
  /** Of what those lines bring in; null when that is nothing. */
  percent: number | null;
  /** Lines left out because their cost is unknown (never bought, no purchase price). */
  costUnknown: number;
}

/**
 * The owner's view while billing (Settings → Bills, "Show profit while billing"): each line's
 * takings after its share of the discount and without sales tax, minus qty × its cost per unit
 * (the item's average cost, paisa). A line with no known cost is left out, not guessed as free.
 * `lines` are in the same order as the lines given to calculateInvoiceTotals.
 */
export function billProfit(totals: InvoiceTotals, lines: { qty: number; cost?: number | null }[]): BillProfit {
  let takings = 0;
  let cost = 0;
  let costUnknown = 0;
  lines.forEach((line, i) => {
    if (line.cost == null) {
      costUnknown += 1;
      return;
    }
    takings += totals.lines[i]!.taxable;
    cost += Math.round(line.qty * line.cost);
  });
  const profit = takings - cost;
  return { profit: profit as Paisa, percent: takings ? Math.round((profit / takings) * 1000) / 10 : null, costUnknown };
}

/** A line's tax rule: its own tax type, else the shop's default; null when the shop has none. */
export function lineTaxRule(
  taxTypeId: string | null | undefined,
  types: { id: string; rate: number; kind: TaxKind; isDefault: boolean }[],
): TaxRule | null {
  const type = (taxTypeId && types.find((t) => t.id === taxTypeId)) || types.find((t) => t.isDefault);
  return type ? { rate: type.rate, kind: type.kind } : null;
}

/** A saved line's tax, as a bill prints it: its rule on the day, value without tax, and tax. */
export interface TaxedLine {
  rate: number | null;
  kind: TaxKind | null;
  taxable: number;
  tax: number;
}

export interface TaxSummaryRow {
  kind: TaxKind;
  rate: number;
  taxable: number;
  tax: number;
}

const KIND_ORDER: Record<TaxKind, number> = { charged: 0, paid_before: 1, exempt: 2 };

/**
 * A bill's tax per rate (FBR wants the value and tax at each rate): charged rates first, highest
 * first, then goods taxed before and exempt goods. The rows add up to the bill's lines. A line
 * without a rule (no tax type at all) counts with the exempt goods: nothing was charged on it.
 */
export function billTaxSummary(lines: TaxedLine[]): TaxSummaryRow[] {
  const rows = new Map<string, TaxSummaryRow>();
  for (const line of lines) {
    const kind = line.kind ?? "exempt";
    const rate = kind === "exempt" ? 0 : (line.rate ?? 0);
    const row = rows.get(`${kind}:${rate}`) ?? { kind, rate, taxable: 0, tax: 0 };
    row.taxable += line.taxable;
    row.tax += line.tax;
    rows.set(`${kind}:${rate}`, row);
  }
  return [...rows.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || b.rate - a.rate);
}

/**
 * A bill line for calculateInvoiceTotals from qty in base units and a price in rupees per base unit.
 * Whole packs are priced per pack, as the shop and the supplier write it: 2 cartons at Rs 1,000 is
 * Rs 2,000, not 24 × Rs 83.33. Anything else per base unit.
 */
export function pricedPerPack(qty: number, price: number, factor: number) {
  // In thousandths, so a pack with parts counts exactly (3.3 Kg is 3 bags of 1.1, not 2.9999999999999996).
  const [q, f] = [Math.round(qty * 1000), Math.round(factor * 1000)];
  return q % f === 0 ? { qty: q / f, unitPrice: toPaisa(price * factor) } : { qty, unitPrice: toPaisa(price) };
}
