import * as React from "react";
import type { TFunction } from "i18next";
import { formatDateLabel } from "../lib/date-range";
import { billTaxSummaryOf, useBillDesign, type Bill } from "../lib/bill";
import { usePrintBusiness } from "../lib/use-print-business";
import { DocumentHeader, PaymentDetailsBlock } from "./DocumentHeader";
import {
  LineBatches,
  BillAdvanceTaxRow,
  BillAmountInWords,
  BillChargesRow,
  BillFooter,
  BillKhata,
  BillPayments,
  BillRow,
  BillSaved,
  LineDiscount,
  BillSignatures,
  BillTerms,
  BillStamp,
  BillBarcode,
  BillFbr,
  BillTaxRows,
  Money,
  billDateLine,
} from "./BillParts";

type BillLine = Bill["lines"][number];

/** The Tax % cell: the rate charged, "Paid*" for goods taxed before, "Exempt". */
function taxRateCell(t: TFunction, line: BillLine): string {
  if (line.tax?.kind === "charged") return `${(line.tax.rate ?? 0) / 100}%`;
  return line.tax?.kind === "paid_before" ? t("paidBefore") : t("exempt");
}

/**
 * The full-page A4 bill a customer keeps (Sale screen, credit and debit notes, reprints), distinct
 * from the till receipt. It follows the shop's bill design: language, logo, the line under the
 * name, the khata block and the closing terms (plans/research/bills.md).
 */
export function InvoiceView({ bill, preview }: { bill: Bill; /** On screen only: no page rules. */ preview?: boolean }) {
  const design = useBillDesign();
  const { t } = design;
  const business = usePrintBusiness(bill.branchId);
  const owes = !bill.voided && bill.kind === "invoice" && (bill.balanceDue > 0 || (bill.khata?.after ?? 0) > 0);
  // A bill that charged sales tax per line prints as a tax invoice (plans/research/sales-tax.md).
  const taxSummary = billTaxSummaryOf(bill);
  const taxed = taxSummary != null;
  const paidBefore = taxSummary?.some((r) => r.kind === "paid_before");
  const furtherTaxed = taxed && (bill.furtherTax ?? 0) > 0;
  // The bill's facts as label + value rows; a row with no value is left out.
  const details = (
    [
      [bill.kind === "invoice" ? t("invoiceNo") : t("noteNo"), bill.number],
      [t("againstBill"), bill.against],
      [t("date"), <span dir="ltr">{billDateLine(bill)}</span>],
      [t("dueOn"), bill.dueDate && bill.balanceDue > 0 && !bill.voided ? formatDateLabel(bill.dueDate) : null],
      [t("cashierLabel"), bill.cashierName],
    ] as [string, React.ReactNode][]
  ).filter(([, value]) => value);
  return (
    <div
      dir={design.dir}
      lang={design.language}
      className="invoice-view relative isolate mx-auto flex w-full max-w-2xl flex-col gap-6 bg-white p-10 text-body text-neutral-900 [print-color-adjust:exact] print:max-w-none print:p-[14mm] print:[box-decoration-break:clone]"
    >
      {/* No page margin, so the browser has no room for its own date, title and link; the padding is the margin. */}
      {!preview && <style>{"@page { size: A4; margin: 0; }"}</style>}
      {design.showLogo && business.logo && (
        // The logo, large and faint, in the middle of the first page (like a printed bill book's).
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 flex h-[297mm] max-h-full items-center justify-center"
        >
          <img
            src={business.logo}
            alt=""
            className="w-1/2 max-w-sm object-contain opacity-[0.07] mix-blend-multiply [filter:brightness(1.06)]"
          />
        </div>
      )}

      <DocumentHeader t={t} showLogo={design.showLogo} tagline={design.header} branchId={bill.branchId}>
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col items-start gap-1">
            <p className="text-headline font-bold text-neutral-900">
              {taxed && bill.kind === "invoice" && business.strn ? t("taxInvoice") : t(bill.kind)}
            </p>
            <BillStamp bill={bill} t={t} />
          </div>
          <BillBarcode bill={bill} className="h-10 w-auto max-w-[45%]" />
        </div>
      </DocumentHeader>

      <div className="grid grid-cols-2 items-start gap-8">
        <div className="min-w-0">
          <p className="text-caption font-semibold uppercase text-neutral-500">{t("billTo")}</p>
          <p dir="auto" className="text-body font-semibold">
            {bill.party?.name ?? t("walkIn")}
          </p>
          {bill.party?.phone && <p className="text-caption text-neutral-600">{bill.party.phone}</p>}
          {bill.party?.taxId && <p className="text-caption text-neutral-600">{t("buyerTaxId", { value: bill.party.taxId })}</p>}
          {bill.party?.strn && <p className="text-caption text-neutral-600">{t("buyerStrn", { value: bill.party.strn })}</p>}
          {taxed && bill.party?.province && (
            <p className="text-caption text-neutral-600">{t(`common:provinces.${bill.party.province}`)}</p>
          )}
          {bill.party?.address && (
            <p dir="auto" className="text-caption text-neutral-600">
              {bill.party.address}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 justify-self-end rounded-lg border border-neutral-200 px-4 py-3 text-caption">
          {details.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className="text-neutral-500">{label}</dt>
              <dd dir="auto" className="whitespace-nowrap text-end font-medium text-neutral-900">
                {value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      </div>

      {/* A tax invoice has many number columns: each takes the width of its figures and the item name the rest. */}
      <table
        className={
          taxed
            ? "w-full table-auto text-caption [&_td+td]:ps-2 [&_td:not(:nth-child(2))]:whitespace-nowrap [&_th+th]:ps-2"
            : "w-full table-fixed text-body"
        }
      >
        <thead className="[display:table-header-group]">
          <tr className="bg-neutral-100 text-caption font-semibold text-neutral-700 [&>th]:py-2 [&>th:first-child]:ps-3 [&>th:last-child]:pe-3">
            <th className={taxed ? "text-start" : "w-10 text-start"}>#</th>
            <th className="text-start">{t("item")}</th>
            <th className={taxed ? "text-end" : "w-16 text-end"}>{t("qty")}</th>
            <th className={taxed ? "text-end" : "w-28 text-end"}>{t("rate")}</th>
            {taxed && (
              <>
                <th className="text-end">{t("valueExclTax")}</th>
                <th className="text-end">{t("taxRate")}</th>
                <th className="text-end">{t("tax")}</th>
                {furtherTaxed && <th className="text-end">{t("furtherTax")}</th>}
              </>
            )}
            <th className={taxed ? "text-end" : "w-32 text-end"}>{t("amount")}</th>
          </tr>
        </thead>
        <tbody>
          {bill.lines.map((line, i) => (
            <tr
              key={`${i}:${line.name}`}
              className="border-b border-neutral-200 [break-inside:avoid] [&>td:first-child]:ps-3 [&>td:last-child]:pe-3"
            >
              <td className="py-2 align-top text-neutral-500 tabular-nums">{i + 1}</td>
              <td dir="auto" className="py-2 align-top [overflow-wrap:anywhere]">
                {line.name}
                {line.description && (
                  <span dir="auto" className="block text-caption text-neutral-500">
                    {line.description}
                  </span>
                )}
                <LineBatches line={line} t={t} className="text-neutral-500" />
                <LineDiscount line={line} t={t} className="text-neutral-500" />
                {taxed && line.hsCode && (
                  <span dir="ltr" className="block text-neutral-500 [overflow-wrap:normal]">
                    {t("hsCode", { value: line.hsCode })}
                  </span>
                )}
              </td>
              <td className="py-2 text-end align-top tabular-nums">
                {line.qty}
                {line.unit && ` ${line.unit}`}
              </td>
              <td className="py-2 text-end align-top">
                <Money paisa={line.unitPrice} />
              </td>
              {line.tax && (
                <>
                  <td className="py-2 text-end align-top">
                    <Money paisa={line.tax.taxable} />
                  </td>
                  <td className="py-2 text-end align-top tabular-nums">{taxRateCell(t, line)}</td>
                  <td className="py-2 text-end align-top">
                    {line.tax.kind === "charged" ? <Money paisa={line.tax.tax} /> : "—"}
                  </td>
                  {furtherTaxed && (
                    <td className="py-2 text-end align-top">{line.furtherTax ? <Money paisa={line.furtherTax} /> : "—"}</td>
                  )}
                </>
              )}
              <td className="py-2 text-end align-top font-medium">
                <Money paisa={line.tax ? line.tax.taxable + line.tax.tax + (line.furtherTax ?? 0) : line.amount} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {taxSummary && (taxSummary.length > 1 || paidBefore) && (
        <div className="flex flex-col gap-2 [break-inside:avoid]">
          {taxSummary.length > 1 && <TaxSummaryTable rows={taxSummary} t={t} />}
          {paidBefore && <p className="text-caption text-neutral-600">{t("paidBeforeNote")}</p>}
        </div>
      )}

      <div className="flex items-start justify-between gap-8 [break-inside:avoid]">
        <BillKhata bill={bill} t={t} className="w-64 rounded-lg border border-neutral-200 p-3 text-caption" />
        <div className="ms-auto flex w-64 flex-col gap-1">
          {/* A tax invoice's lines are already after the discount, so the value without tax and the tax add up to the total. */}
          {(bill.discount > 0 || (!taxed && (bill.tax > 0 || (bill.advanceTax ?? 0) > 0)) || (bill.charges ?? 0) > 0) && (
            <BillRow label={t("subtotal")} className="text-neutral-600">
              <Money paisa={bill.subtotal} />
            </BillRow>
          )}
          {bill.discount > 0 && (
            <BillRow label={t("discount")} className="text-neutral-600">
              <Money paisa={bill.discount} negative />
            </BillRow>
          )}
          <BillTaxRows bill={bill} t={t} invoice className="text-neutral-600" />
          <BillChargesRow bill={bill} t={t} className="text-neutral-600" />
          <BillAdvanceTaxRow bill={bill} t={t} className="text-neutral-600" />
          <BillRow label={t("total")} strong className="mt-1 border-y-2 border-neutral-900 py-1.5 text-headline">
            <Money paisa={bill.total} />
          </BillRow>
          <BillAmountInWords bill={bill} className="text-end text-caption italic text-neutral-600" />
          <BillSaved bill={bill} t={t} className="text-end text-caption" />
          <BillPayments bill={bill} t={t} />
        </div>
      </div>

      {bill.notes && (
        <div className="border-t border-neutral-200 pt-4">
          <p className="text-caption font-medium uppercase text-neutral-500">{t("notes")}</p>
          <p dir="auto" className="whitespace-pre-line text-body text-neutral-700">
            {bill.notes}
          </p>
        </div>
      )}

      <BillFbr bill={bill} t={t} className="border-t border-neutral-200 pt-4 text-body" />
      {owes && <PaymentDetailsBlock heading={t("howToPay")} />}
      <BillTerms className="flex flex-col gap-0.5 border-t border-neutral-200 pt-4 text-body text-neutral-800" />
      <BillSignatures bill={bill} t={t} />
      <BillFooter bill={bill} t={t} withTerms={false} className="pt-2 text-caption text-neutral-600" />
    </div>
  );
}

/** Value and tax at each rate, when a bill mixes rates (FBR's per-rate breakdown). */
function TaxSummaryTable({ rows, t }: { rows: NonNullable<ReturnType<typeof billTaxSummaryOf>>; t: TFunction }) {
  return (
    <table className="w-80 text-caption">
      <thead>
        <tr className="border-b border-neutral-300 text-neutral-500">
          <th className="py-1 text-start font-medium">{t("taxSummary")}</th>
          <th className="py-1 text-end font-medium">{t("valueExclTax")}</th>
          <th className="py-1 text-end font-medium">{t("tax")}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.kind}:${r.rate}`} className="border-b border-neutral-100">
            <td className="py-1">
              {r.kind === "charged"
                ? t("salesTaxAt", { rate: r.rate / 100 })
                : r.kind === "paid_before"
                  ? t("paidBeforeAt", { rate: r.rate / 100 })
                  : t("exemptGoods")}
            </td>
            <td className="py-1 text-end">
              <Money paisa={r.taxable} />
            </td>
            <td className="py-1 text-end">{r.kind === "charged" ? <Money paisa={r.tax} /> : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
