import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import { formatDateLabel } from "../lib/date-range";

export interface InvoiceLine {
  name: string;
  qty: number;
  unitPrice: number; // rupees
}

export interface InvoiceViewProps {
  businessName: string;
  invoiceNumber: string;
  date: number;
  partyName?: string | null;
  partyPhone?: string | null;
  partyAddress?: string | null;
  lines: InvoiceLine[];
  subtotal: number; // paisa
  discountAmount: number; // paisa
  taxAmount: number; // paisa
  total: number; // paisa
  notes?: string;
}

/**
 * A proper full-page A4 invoice — distinct from ReceiptView, which is the compact
 * thermal/A4-receipt layout POS uses. This is what Print/Save PDF produce for a
 * regular New Sale: a document a customer keeps, not a till slip.
 */
export function InvoiceView({
  businessName,
  invoiceNumber,
  date,
  partyName,
  partyPhone,
  partyAddress,
  lines,
  subtotal,
  discountAmount,
  taxAmount,
  total,
  notes,
}: InvoiceViewProps) {
  const { t } = useTranslation(["invoice", "common"]);
  return (
    <div className="invoice-view mx-auto flex w-full max-w-2xl flex-col gap-6 bg-white p-10 text-body text-neutral-900">
      <style>{"@page { size: A4; margin: 20mm; }"}</style>

      <div className="flex items-start justify-between border-b border-neutral-200 pb-6">
        <div>
          <p className="text-display text-neutral-900">{businessName}</p>
        </div>
        <div className="text-end">
          <p className="text-headline text-neutral-900">{t("invoice:invoiceHeading")}</p>
          <p className="text-caption text-neutral-500">#{invoiceNumber}</p>
          <p className="text-caption text-neutral-500">{formatDateLabel(date)}</p>
        </div>
      </div>

      {partyName && (
        <div>
          <p className="text-caption font-medium uppercase text-neutral-500">{t("invoice:billTo")}</p>
          <p className="text-body font-medium text-neutral-900">{partyName}</p>
          {partyPhone && <p className="text-caption text-neutral-600">{partyPhone}</p>}
          {partyAddress && <p className="text-caption text-neutral-600">{partyAddress}</p>}
        </div>
      )}

      <table className="w-full text-body">
        <thead>
          <tr className="border-b border-neutral-300 text-caption text-neutral-500">
            <th className="py-2 text-start">{t("invoice:item")}</th>
            <th className="py-2 text-end">{t("invoice:qty")}</th>
            <th className="py-2 text-end">{t("invoice:rate")}</th>
            <th className="py-2 text-end">{t("invoice:amount")}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i} className="border-b border-neutral-100">
              <td className="py-2">{line.name}</td>
              <td className="py-2 text-end">{line.qty}</td>
              <td className="py-2 text-end">{formatMoney(line.unitPrice * 100)}</td>
              <td className="py-2 text-end font-medium">{formatMoney(line.qty * line.unitPrice * 100)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="flex flex-col items-end gap-1 self-end">
        <div className="flex w-56 justify-between text-body text-neutral-500">
          <span>{t("common:subtotal")}</span>
          <span>{formatMoney(subtotal)}</span>
        </div>
        {discountAmount > 0 && (
          <div className="flex w-56 justify-between text-body text-neutral-500">
            <span>{t("common:discount")}</span>
            <span>-{formatMoney(discountAmount)}</span>
          </div>
        )}
        {taxAmount > 0 && (
          <div className="flex w-56 justify-between text-body text-neutral-500">
            <span>{t("common:tax")}</span>
            <span>{formatMoney(taxAmount)}</span>
          </div>
        )}
        <div className="flex w-56 justify-between border-t border-neutral-300 pt-1 text-headline text-neutral-900">
          <span>{t("common:total")}</span>
          <span>{formatMoney(total)}</span>
        </div>
      </div>

      {notes && (
        <div className="border-t border-neutral-200 pt-4">
          <p className="text-caption font-medium uppercase text-neutral-500">{t("common:notes")}</p>
          <p className="text-body text-neutral-700">{notes}</p>
        </div>
      )}

      <p className="text-center text-caption text-neutral-500">{t("invoice:thankYou")}</p>
    </div>
  );
}
