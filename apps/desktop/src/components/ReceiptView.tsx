import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import type { PrinterType } from "@business-suite/types";
import { formatDateLabel } from "../lib/date-range";

export interface ReceiptLine {
  name: string;
  qty: number;
  unitPrice: number; // rupees
}

export interface ReceiptViewProps {
  businessName: string;
  invoiceNumber: string;
  date: number;
  partyName?: string | null;
  lines: ReceiptLine[];
  total: number; // paisa
  printerType: PrinterType;
}

/**
 * The @page size is what actually matters for thermal printing — an 80mm roll printer
 * fed A4-sized content just prints one line per page forever. This is injected as a
 * real <style> tag (not a Tailwind class) because @page isn't something Tailwind's
 * utility classes can express.
 */
export function ReceiptView({ businessName, invoiceNumber, date, partyName, lines, total, printerType }: ReceiptViewProps) {
  const { t } = useTranslation(["receipt", "common"]);
  return (
    <div className="receipt-view mx-auto flex flex-col gap-2 bg-white p-4 text-body text-neutral-900">
      <style>
        {printerType === "thermal"
          ? "@page { size: 80mm auto; margin: 3mm; } .receipt-view { width: 74mm; }"
          : "@page { size: A4; margin: 16mm; } .receipt-view { width: 100%; max-width: 480px; }"}
      </style>

      <div className="text-center">
        <p className="text-headline">{businessName}</p>
        <p className="text-caption text-neutral-500">{t("receipt:invoiceNumber", { number: invoiceNumber })}</p>
        <p className="text-caption text-neutral-500">{formatDateLabel(date)}</p>
        {partyName && <p className="text-caption text-neutral-500">{t("receipt:billTo", { name: partyName })}</p>}
      </div>

      <div className="border-t border-dashed border-neutral-400" />

      <table className="w-full text-caption">
        <thead>
          <tr className="border-b border-dashed border-neutral-400">
            <th className="py-1 text-start">{t("receipt:item")}</th>
            <th className="py-1 text-end">{t("receipt:qty")}</th>
            <th className="py-1 text-end">{t("receipt:amount")}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => (
            <tr key={i}>
              <td className="py-1">{line.name}</td>
              <td className="py-1 text-end">{line.qty}</td>
              <td className="py-1 text-end">{formatMoney(line.qty * line.unitPrice * 100)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="border-t border-dashed border-neutral-400" />

      <div className="flex justify-between text-headline">
        <span>{t("common:total")}</span>
        <span>{formatMoney(total)}</span>
      </div>

      <p className="text-center text-caption text-neutral-500">{t("receipt:thankYou")}</p>
    </div>
  );
}
