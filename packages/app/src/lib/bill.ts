import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { formatMoney, type BillLanguage, type Province } from "@business-suite/types";
import type { SaleDetail } from "@business-suite/core";
import { billTaxSummary, type TaxedLine, type TaxSummaryRow } from "@business-suite/core/client";
import { isRtlLanguage } from "./i18n";

/** What a printed bill shows, in paisa (plans/research/bills.md). Built from the saved sale, so a reprint matches the original. */
export interface Bill {
  kind: "invoice" | "creditNote" | "debitNote";
  number: string;
  /** The branch it was made at: its name and address print on the bill (and on reprints elsewhere). */
  branchId?: string | null;
  /** The original bill's number, on a credit or debit note. */
  against?: string | null;
  date: number;
  /** Time of day, only when the bill was saved on its own date (a backdated sale prints just the day). */
  time?: number | null;
  party?: {
    name: string;
    phone?: string | null;
    address?: string | null;
    /** NTN or CNIC, STRN and province, printed on a tax invoice. */
    taxId?: string | null;
    strn?: string | null;
    province?: Province | null;
  } | null;
  cashierName?: string | null;
  /** `amount` = qty × rate, less `discount` (the item's own); `tax` only on a bill that charged sales tax per line, with any further tax beside it. */
  /** qty and unitPrice are per `unit`: the pack it was sold in ("Carton"), else the item's own unit. */
  lines: {
    name: string;
    /** The line's own note, under its name. */
    description?: string | null;
    /** The batches a medicine left from, under its name. */
    batches?: { batchNo: string; expiresOn: number | null }[];
    qty: number;
    unit?: string | null;
    unitPrice: number;
    discount?: number;
    amount: number;
    tax?: TaxedLine | null;
    furtherTax?: number;
    hsCode?: string | null;
  }[];
  subtotal: number;
  discount: number;
  tax: number;
  /** Further tax (a buyer with no STRN) and advance income tax (236H), both inside `total`. */
  furtherTax?: number;
  advanceTax?: number;
  /** Extra charges on top of the goods (delivery, packing) and what they were for. */
  charges?: number;
  chargesLabel?: string | null;
  /** When an unpaid khata bill should be paid. */
  dueDate?: number | null;
  /** How the bill charged sales tax per line: true = in the prices, false = on top; null = no sales tax, or an older bill (one Tax row). */
  pricesIncludeTax?: boolean | null;
  total: number;
  /** Per account; negative = paid back to the customer. `cash`: a cash account, printed as "Cash" whatever its name. */
  payments: { account: string; cash?: boolean; amount: number }[];
  exchangeCredit: number;
  /** Cash handed over and change, known only on the receipt printed right after the sale. */
  cash?: { received: number; change: number } | null;
  /** Still unpaid on this bill. */
  balanceDue: number;
  /** A khata customer's balance before and after this bill (+ = they owe us). */
  khata?: { before: number; after: number } | null;
  notes?: string | null;
  /** A bill for FBR: FBR's number once FBR took it (printed with its QR code), null while waiting. */
  fbr?: { invoiceNo: string | null } | null;
  /** Printed again later: marked so nobody takes it for a second sale. */
  duplicate?: boolean;
  voided?: boolean;
}

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString();

/** A saved sale as a bill. `cash` comes from the till at the moment of sale; a reprint passes `duplicate`. */
export function billFromSale(sale: SaleDetail, options: { duplicate?: boolean; cash?: Bill["cash"] } = {}): Bill {
  const paid = sale.payments.reduce((s, p) => s + p.amount, 0) + sale.exchangeCredit;
  const voided = sale.voidedAt != null;
  return {
    kind: "invoice",
    number: sale.invoiceNumber,
    branchId: sale.branchId,
    date: sale.date,
    time: sameDay(sale.date, sale.createdAt) ? sale.createdAt : null,
    party: sale.partyName
      ? {
          name: sale.partyName,
          phone: sale.partyPhone,
          address: sale.partyAddress,
          taxId: sale.partyTaxId,
          strn: sale.partyStrn,
          province: sale.partyProvince,
        }
      : null,
    cashierName: sale.cashierName,
    lines: sale.lines.map((l) => ({
      name: l.itemName,
      description: l.description,
      batches: l.batches,
      // Sold in packs: "2 Carton × Rs 1,200" (the line keeps base units and the price per base unit).
      qty: l.qty / l.unitFactor,
      unit: l.unitName,
      unitPrice: l.unitPrice * l.unitFactor,
      discount: l.itemDiscount,
      amount: l.lineTotal,
      tax:
        sale.pricesIncludeTax != null && l.amount != null
          ? { rate: l.taxRate, kind: l.taxKind, taxable: l.amount - l.tax - l.furtherTax, tax: l.tax }
          : null,
      furtherTax: l.furtherTax,
      hsCode: l.hsCode,
    })),
    subtotal: sale.subtotal,
    discount: sale.discount,
    tax: sale.tax,
    furtherTax: sale.furtherTax,
    advanceTax: sale.advanceTax,
    charges: sale.charges,
    chargesLabel: sale.chargesLabel,
    dueDate: sale.dueDate,
    pricesIncludeTax: sale.pricesIncludeTax,
    total: sale.total,
    payments: sale.payments.map((p) => ({
      account: p.accountName,
      cash: p.accountType === "cash",
      amount: p.amount,
    })),
    exchangeCredit: sale.exchangeCredit,
    cash: options.cash && options.cash.change > 0 ? options.cash : null,
    balanceDue: voided ? 0 : Math.max(0, sale.total - paid),
    khata:
      sale.partyBalanceBefore != null && !voided
        ? {
            before: sale.partyBalanceBefore,
            after: sale.partyBalanceBefore + sale.total - paid,
          }
        : null,
    fbr: sale.fbr ? { invoiceNo: sale.fbr.status === "sent" ? sale.fbr.invoiceNo : null } : null,
    duplicate: options.duplicate,
    voided,
  };
}

/** A bill's sales tax per rate, from its lines; null when it charged none per line (older bills print their one Tax row). */
export function billTaxSummaryOf(bill: Bill): TaxSummaryRow[] | null {
  if (bill.pricesIncludeTax == null) return null;
  return billTaxSummary(bill.lines.flatMap((l) => (l.tax ? [l.tax] : [])));
}

/** A saved sale's bill, fetched fresh (so a reprint shows what's recorded). */
export async function loadSaleBill(saleId: string, options?: Parameters<typeof billFromSale>[1]): Promise<Bill> {
  const sale = await window.api.getSaleDetail(saleId);
  if (!sale) throw new Error("This sale couldn't be found.");
  return billFromSale(sale, options);
}

/** The shop's bill settings. */
export interface BillDesign {
  header: string | null;
  footer: string | null;
  language: BillLanguage;
  showLogo: boolean;
  showBalance: boolean;
  /** "You saved Rs X" under the total of a discounted bill. */
  showSaved: boolean;
  /** The total in words on A4 bills (English and Roman Urdu bills). */
  amountInWords: boolean;
  /** "Received by" / "Delivered by" lines at the bottom of A4 bills. */
  signatureLines: boolean;
}

/** Settings → Bills previews unsaved changes by providing them here. */
const DraftDesign = React.createContext<BillDesign | null>(null);
export const BillDesignPreview = DraftDesign.Provider;

/** The bill settings plus a translator fixed to the bill's language (not the screen's). */
export function useBillDesign(): BillDesign & {
  t: TFunction;
  dir: "rtl" | "ltr";
} {
  const draft = React.useContext(DraftDesign);
  const { i18n } = useTranslation();
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const b = status?.business;
  const design: BillDesign = draft ?? {
    header: b?.billHeader ?? null,
    footer: b?.billFooter ?? null,
    language: b?.billLanguage ?? "en",
    showLogo: b?.billShowLogo ?? true,
    showBalance: b?.billShowBalance ?? true,
    showSaved: b?.billShowSaved ?? true,
    amountInWords: b?.billAmountInWords ?? true,
    signatureLines: b?.billSignatureLines ?? false,
  };
  const t = React.useMemo(() => i18n.getFixedT(design.language, "bill"), [i18n, design.language]);
  return { ...design, t, dir: isRtlLanguage(design.language) ? "rtl" : "ltr" };
}

/** "Rs 500" owed, or "Rs 500 advance" when the customer is in credit. */
export function balanceLabel(t: TFunction, paisa: number): string {
  return paisa < 0 ? t("advance", { amount: formatMoney(-paisa) }) : formatMoney(paisa);
}

/** The time printed on a bill: "2:05 PM". */
export function billTime(at: number): string {
  return new Date(at).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}
