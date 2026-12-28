import * as React from "react";
import type { TFunction } from "i18next";
import { cn, QrCode } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { balanceLabel, billTaxSummaryOf, billTime, useBillDesign, type Bill } from "../lib/bill";
import { amountInWords, formatExpiry } from "@business-suite/core/client";
import { formatDateLabel } from "../lib/date-range";
import { Barcode } from "./Barcode";

/** Pieces every printed bill shares, receipt or A4 (plans/research/bills.md). */

/** Money stays left to right inside an Urdu bill ("Rs 600", not "600 Rs"). */
export function Money({ paisa, negative, className }: { paisa: number; negative?: boolean; className?: string }) {
  return (
    <span dir="ltr" className={cn("whitespace-nowrap tabular-nums", className)}>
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
    // No room for both (a big total on a 58 mm roll): the amount drops below its label, never off the paper.
    <div
      className={cn(
        "flex flex-wrap items-baseline justify-between gap-x-3 [&>:last-child]:ms-auto",
        strong && "font-semibold",
        className,
      )}
    >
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
      {bill.payments.map((p, i) => {
        // The customer sees how they paid ("Paid (Cash)", "Paid (JazzCash)"), not the shop's account name ("Cash In Hand").
        const account = p.cash ? t("cash") : p.account;
        return (
          <BillRow key={i} label={t(p.amount < 0 ? "paidBack" : "paidWith", { account })}>
            <Money paisa={Math.abs(p.amount)} negative={p.amount < 0} />
          </BillRow>
        );
      })}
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

/**
 * FBR's printing rule (plans/research/fbr-integration.md §5): FBR's invoice number, its QR code (1 inch,
 * version 2) and the Digital Invoicing mark (text until the shop has FBR's logo file). Before FBR
 * answers: "waiting", and a reprint later carries the number. `stacked`: one column (till receipts).
 */
export function BillFbr({ bill, t, stacked, className }: { bill: Bill; t: TFunction; stacked?: boolean; className?: string }) {
  if (!bill.fbr || bill.kind !== "invoice" || bill.voided) return null;
  const number = bill.fbr.invoiceNo;
  if (!number) return <p className={className}>{t("fbrWaiting")}</p>;
  return (
    <div
      className={cn("flex gap-3 [break-inside:avoid]", stacked ? "flex-col items-center text-center" : "items-center", className)}
    >
      <QrCode value={number} label={t("fbrQr")} className="h-[1in] w-[1in] shrink-0" />
      <div className={cn("flex min-w-0 flex-col gap-0.5", stacked && "items-center")}>
        <span className="w-fit rounded border border-current px-1.5 py-0.5 text-caption font-bold uppercase tracking-wide">
          {t("fbrMark")}
        </span>
        <span className="text-caption">{t("fbrInvoiceNo")}</span>
        <span dir="ltr" className="break-all font-mono font-semibold">
          {number}
        </span>
      </div>
    </div>
  );
}

/**
 * The shop's terms, a paragraph per line, each in its own direction: an Urdu line reads right to
 * left beside an English one ("خریدا ہوا مال واپس یا تبدیل ہو سکتا ہے۔" over "No return without the bill.").
 */
export function BillTerms({ className }: { className?: string }) {
  const { footer } = useBillDesign();
  if (!footer) return null;
  return (
    <div className={className}>
      {footer.split("\n").map((line, i) => (
        <p key={i} dir="auto">
          {line || " "}
        </p>
      ))}
    </div>
  );
}

/** The bill's closing: the terms (unless printed elsewhere) and the thank-you line. */
export function BillFooter({
  bill,
  t,
  className,
  withTerms = true,
}: {
  bill: Bill;
  t: TFunction;
  className?: string;
  withTerms?: boolean;
}) {
  const { footer } = useBillDesign();
  const thanks = bill.kind === "invoice" && !bill.voided;
  if (!(withTerms && footer) && !thanks) return null;
  return (
    <div className={cn("flex flex-col gap-1 text-center", className)}>
      {withTerms && <BillTerms />}
      {thanks && <p>{t("thankYou")}</p>}
    </div>
  );
}

/** Show the subtotal above the total: only when something sits between them (a discount, tax added on top, extra charges). */
export function billShowsSubtotal(bill: Bill): boolean {
  return bill.discount > 0 || (bill.tax > 0 && bill.pricesIncludeTax !== true) || billAddsOnTop(bill);
}

/** Charges, further tax or advance income tax added above the goods. */
export function billAddsOnTop(bill: Bill): boolean {
  return (bill.charges ?? 0) > 0 || (bill.furtherTax ?? 0) > 0 || (bill.advanceTax ?? 0) > 0;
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

/** Advance income tax (236H) above the total, after the charges. */
export function BillAdvanceTaxRow({ bill, t, className }: { bill: Bill; t: TFunction; className?: string }) {
  if (!bill.advanceTax) return null;
  return (
    <BillRow label={t("advanceTax")} className={className}>
      <Money paisa={bill.advanceTax} />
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
  const saved = bill.discount + bill.lines.reduce((sum, l) => sum + (l.discount ?? 0), 0);
  if (!showSaved || bill.kind !== "invoice" || bill.voided || saved <= 0) return null;
  return <p className={cn("text-center font-semibold", className)}>{t("youSaved", { amount: formatMoney(saved) })}</p>;
}

/** "Discount −Rs 20" on a line sold with a discount of its own: why qty × rate isn't its amount. */
export function LineDiscount({ line, t, className }: { line: Bill["lines"][number]; t: TFunction; className?: string }) {
  if (!line.discount) return null;
  return (
    <span className={cn("block text-caption", className)}>
      {t("discount")} <Money paisa={line.discount} negative />
    </span>
  );
}

/** The batch and expiry of each batch a medicine left from ("Batch PN2411 · Exp 08/2027"). */
export function LineBatches({ line, t, className }: { line: Bill["lines"][number]; t: TFunction; className?: string }) {
  return line.batches?.map((b) => (
    <span key={b.batchNo} dir="ltr" className={cn("block text-caption", className)}>
      {b.expiresOn == null
        ? t("bill:batchLineNoExpiry", { batch: b.batchNo })
        : t("bill:batchLine", { batch: b.batchNo, expiry: formatExpiry(b.expiresOn) })}
    </span>
  ));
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
 * The tax rows above the total: one per rate added on top, or an older bill's one Tax row, then any further
 * tax (always on top). The A4 tax invoice (`invoice`) always lists the value without tax and the tax at each
 * rate, inside the prices or not.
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
  const furtherTax = bill.furtherTax ? (
    <BillRow label={t("furtherTax")} className={className}>
      <Money paisa={bill.furtherTax} />
    </BillRow>
  ) : null;
  if (bill.pricesIncludeTax && !invoice) return furtherTax;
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
      {furtherTax}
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
