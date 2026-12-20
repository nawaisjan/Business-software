import type { TFunction } from "i18next";
import { formatMoney } from "@business-suite/types";

/** A bill as a WhatsApp message: who it's for, one line per item, the total (amounts in paisa). */
export function billWhatsAppText(
  t: TFunction,
  name: string,
  lines: { name: string; qty: number; unit?: string | null; amount: number }[],
  total: number,
): string {
  return [
    t("sales:whatsappInvoiceFor", { name }),
    ...lines.map((l) => `${l.name} x${l.qty}${l.unit ? ` ${l.unit}` : ""} — ${formatMoney(l.amount)}`),
    t("sales:whatsappTotal", { amount: formatMoney(total) }),
  ].join("\n");
}
