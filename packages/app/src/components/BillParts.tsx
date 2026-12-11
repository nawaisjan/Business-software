import * as React from "react";
import type { TFunction } from "i18next";
import { cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { balanceLabel, billTaxSummaryOf, billTime, useBillDesign, type Bill } from "../lib/bill";
import { amountInWords } from "@business-suite/core/client";
import { formatDateLabel } from "../lib/date-range";
import { Barcode } from "./Barcode";

/** Pieces every printed bill shares, receipt or A4 (plans/research/bills.md). */

/** Money stays left to right inside an Urdu bill ("Rs 600", not "600 Rs"). */
export function Money({ paisa, negative, className }: { paisa: number; negative?: boolean; className?: string }) {
  return (
    <span dir="ltr" className={cn("tabular-nums", className)}>
      {negative ? "−" : ""}
      {formatMoney(paisa)}
    </span>
  );
}

/** The bill's date, with its time when it was saved that day. */
export function billDateLine(bill: Bill): string {
  return bill.time ? `${formatDateLabel(bill.date)}, ${billTime(bill.time)}` : formatDateLabel(bill.date);
}

/** DUPLICATE on a reprint; VOID, large, on a cancelled bill. */
export function BillStamp({ bill, t }: { bill: Bill; t: TFunction }) {
  if (bill.voided)
    return <p className="mt-1 border-2 border-current px-2 py-1 text-center text-headline font-bold uppercase">{t("voided")}</p>;
  if (bill.duplicate)
    return (
      <p className="mt-1 inline-block border border-current px-2 text-caption font-semibold tracking-wide">{t("duplicate")}</p>
    );
  return null;
}

/** One label + amount row; `strong` for the total and what's still owed. */
export function BillRow({
  label,
  children,
  strong,
  className,
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  strong?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3", strong && "font-semibold", className)}>
      <span>{label}</span>
      {children}
    </div>
  );
}

/** How the bill was paid: each account, a return's credit, cash handed over and change, and what's still due. */
export function BillPayments({ bill, t }: { bill: Bill; t: TFunction }) {
  if (bill.voided || (bill.payments.length === 0 && !bill.exchangeCredit && !bill.balanceDue)) return null;
  return (
    <>
      {bill.payments.map((p) => (
        <BillRow key={p.account} label={p.amount < 0 ? t("paidBack", { account: p.account }) : p.account}>
          <Money paisa={Math.abs(p.amount)} negative={p.amount < 0} />
        </BillRow>
      ))}
      {bill.exchangeCredit > 0 && (
        <BillRow label={t("returnCredit")}>
          <Money paisa={bill.exchangeCredit} />
        </BillRow>
      )}
      {bill.cash && (
        <>
          <BillRow label={t("cashReceived")}>
            <Money paisa={bill.cash.received} />
          </BillRow>
          <BillRow label={t("change")} strong>
            <Money paisa={bill.cash.change} />
          </BillRow>
        </>
      )}
      {bill.balanceDue > 0 && (
        <BillRow label={t("balanceDue")} strong>
          <Money paisa={bill.balanceDue} />
        </BillRow>
      )}
    </>
  );
}

/** A khata customer's running position: before this bill, the bill, paid on it, and where it leaves them. */
export function BillKhata({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  const { showBalance } = useBillDesign();
  if (!showBalance || !bill.khata) return null;
  const paid = bill.total - (bill.khata.after - bill.khata.before);
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      <p className="font-semibold">{t("khataHeading")}</p>
      <BillRow label={t("previousBalance")}>
        <span dir="ltr" className="tabular-nums">
          {balanceLabel(t, bill.khata.before)}
        </span>
      </BillRow>
      <BillRow label={t("thisBill")}>
        <Money paisa={bill.total} />
      </BillRow>
      {paid !== 0 && (
        <BillRow label={t("paid")}>
          <Money paisa={Math.abs(paid)} negative={paid > 0} />
        </BillRow>
      )}
      <BillRow label={t("balanceNow")} strong>
        <span dir="ltr" className="tabular-nums">
          {balanceLabel(t, bill.khata.after)}
        </span>
      </BillRow>
    </div>
  );
}

/** The shop's own closing lines (terms, "Goods once sold…") and, on a sale, the thank-you. */
/**
 * The bill number as a barcode on a sale's bill (plans/research/camera-scanning.md, step 3): scanning it
 * at the register or on Returns opens the return for this bill. Not on notes or voided bills.
 */
export function BillBarcode({ bill, className }: { bill: Bill; className?: string }) {
  if (bill.kind !== "invoice" || bill.voided) return null;
  return <Barcode value={bill.number} height={40} width={2} margin={0} displayValue={false} className={className} />;
}

export function BillFooter({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  const { footer } = useBillDesign();
  if (!footer && bill.kind !== "invoice") return null;
  return (
    <div className={cn("flex flex-col gap-1 text-center", className)}>
      {footer && (
        <p dir="auto" className="whitespace-pre-line">
          {footer}
        </p>
      )}
      {bill.kind === "invoice" && !bill.voided && <p>{t("thankYou")}</p>}
    </div>
  );
}

/** Show the subtotal above the total: only when something sits between them (a discount, tax added on top, extra charges). */
export function billShowsSubtotal(bill: Bill): boolean {
  return bill.discount > 0 || (bill.tax > 0 && bill.pricesIncludeTax !== true) || (bill.charges ?? 0) > 0;
}

/** Extra charges above the total, under their own name ("Delivery"). */
export function BillChargesRow({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  if (!bill.charges) return null;
  return (
    <BillRow label={bill.chargesLabel || t("charges")} className={className}>
      <Money paisa={bill.charges} />
    </BillRow>
  );
}

/** "Due date: 24 Dec 2026" on a bill still owed. */
export function BillDueLine({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  if (!bill.dueDate || bill.balanceDue <= 0 || bill.voided) return null;
  return <p className={className}>{t("dueDate", { date: formatDateLabel(bill.dueDate) })}</p>;
}

/** "You saved Rs 150" under the total of a discounted sale (Settings → Bills). */
export function BillSaved({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  const { showSaved } = useBillDesign();
  if (!showSaved || bill.kind !== "invoice" || bill.voided || bill.discount <= 0) return null;
  return <p className={cn("text-center font-semibold", className)}>{t("youSaved", { amount: formatMoney(bill.discount) })}</p>;
}

/** The total in words ("Rupees Two Thousand Only"), on A4 bills in English or Roman Urdu. */
export function BillAmountInWords({ bill, className }: { bill: Bill; className?: string }) {
  const { amountInWords: show, language } = useBillDesign();
  if (!show || language === "ur" || bill.voided) return null;
  return (
    <p dir="ltr" className={className}>
      {amountInWords(bill.total)}
    </p>
  );
}

/** "Received by" and "Delivered by" lines to sign, at the bottom of an A4 sale. */
export function BillSignatures({ bill, t }: { bill: Bill; t: TFunction }) {
  const { signatureLines } = useBillDesign();
  if (!signatureLines || bill.kind !== "invoice" || bill.voided) return null;
  return (
    <div className="flex justify-between gap-16 pt-10 text-caption text-neutral-700 [break-inside:avoid]">
      {[t("receivedBy"), t("deliveredBy")].map((label) => (
        <p key={label} className="w-48 border-t border-neutral-400 pt-1 text-center">
          {label}
        </p>
      ))}
    </div>
  );
}

/**
 * The tax rows above the total: one per rate added on top, or an older bill's one Tax row. The A4
 * tax invoice (`invoice`) always lists the value without tax and the tax at each rate, inside the prices or not.
 */
export function BillTaxRows({
  bill,
  t,
  className,
  invoice,
}: {
  bill: Bill;
  t: TFunction;
  className?: string;
  invoice?: boolean;
}) {
  const summary = billTaxSummaryOf(bill);
  if (!summary)
    return bill.tax > 0 ? (
      <BillRow label={t("tax")} className={className}>
        <Money paisa={bill.tax} />
      </BillRow>
    ) : null;
  if (bill.pricesIncludeTax && !invoice) return null;
  return (
    <>
      {invoice && (
        <BillRow label={t("valueExclTax")} className={className}>
          <Money paisa={summary.reduce((s, r) => s + r.taxable, 0)} />
        </BillRow>
      )}
      {summary
        .filter((r) => r.kind === "charged")
        .map((r) => (
          <BillRow key={r.rate} label={t("salesTaxAt", { rate: r.rate / 100 })} className={className}>
            <Money paisa={r.tax} />
          </BillRow>
        ))}
    </>
  );
}

/** Under a receipt's total when prices include tax: "Incl. sales tax 18%: Rs 90", per rate. */
export function BillIncludedTax({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  const summary = billTaxSummaryOf(bill);
  if (!summary || !bill.pricesIncludeTax) return null;
  return (
    <>
      {summary
        .filter((r) => r.kind === "charged")
        .map((r) => (
          <BillRow key={r.rate} label={t("inclSalesTaxAt", { rate: r.rate / 100 })} className={className}>
            <Money paisa={r.tax} />
          </BillRow>
        ))}
    </>
  );
}
