import * as React from "react";
import { useTranslation } from "react-i18next";
import { Printer, Check, CircleCheck, MessageCircle } from "lucide-react";
import { Button, Kbd } from "@business-suite/ui";
import { formatMoney, type PrinterType } from "@business-suite/types";
import { whatsAppUrl } from "@business-suite/core/client";
import type { Bill } from "../lib/bill";
import { ReceiptView } from "./ReceiptView";
import { usePrint } from "../lib/printing";
import { useHotkey } from "../lib/use-hotkey";
import { billWhatsAppText } from "../lib/whatsapp";
import { useErrorToast } from "../lib/use-error-toast";

/**
 * Replaces the calling screen's own render output while a receipt is up — same
 * print:hidden-on-chrome pattern as ReportShell, just without a Modal portal in the
 * way. A Radix Dialog portal would leave the screen underneath still in the DOM,
 * which would print alongside (or instead of) the receipt. `autoPrint` prints once on
 * arrival ("Save & Print"); Print stays available for another copy.
 *
 * `saved` (the register, right after paying): a "Sale saved" line, the change to hand back in
 * large type, and New sale on Enter, so the next customer is one key away.
 */
export function ReceiptScreen({
  bill,
  printerType,
  onDone,
  autoPrint = false,
  saved,
}: {
  bill: Bill;
  printerType: PrinterType;
  onDone: () => void;
  autoPrint?: boolean;
  saved?: { change: number };
}) {
  const { t } = useTranslation(["receipt", "common", "sales"]);
  const print = usePrint();
  const showError = useErrorToast();
  const paperRef = React.useRef<HTMLDivElement>(null);
  useHotkey("Enter", onDone, { enabled: !!saved });

  React.useEffect(() => {
    if (!autoPrint) return;
    // Let the receipt lay out first so its height (the cut point) is measured right.
    const id = setTimeout(() => void print(paperRef.current, "receipt"), 300);
    return () => clearTimeout(id);
    // Once per receipt (not again when settings load).
  }, [bill]);

  async function share() {
    const text = billWhatsAppText(t, bill.party?.name ?? t("common:walkInCustomer"), bill.lines, bill.total);
    try {
      await window.api.openExternal(whatsAppUrl(text, bill.party?.phone));
    } catch (e) {
      showError(e, t("sales:whatsappFailed"));
    }
  }

  return (
    <div className="flex flex-col items-center gap-4">
      {saved && (
        <div className="flex w-full max-w-md flex-col gap-3 print:hidden" role="status">
          <p className="flex items-center gap-2 text-body text-neutral-700">
            <CircleCheck className="h-5 w-5 text-success-600" aria-hidden="true" />
            <span className="font-semibold text-neutral-900">{t("receipt:saved")}</span>
            <span className="text-neutral-500">· {t("receipt:billNumber", { number: bill.number })}</span>
          </p>
          {saved.change > 0 && (
            <div className="flex items-baseline justify-between rounded-lg bg-success-50 px-5 py-4 text-success-900">
              <span className="text-body font-medium">{t("receipt:change")}</span>
              <span className="text-display tabular-nums">{formatMoney(saved.change)}</span>
            </div>
          )}
        </div>
      )}
      {/* Phones: the two shares side by side, the next sale under them at full width. */}
      <div className="flex w-full max-w-md flex-wrap justify-end gap-2 max-md:grid max-md:grid-cols-2 max-md:[&>*]:h-12 print:hidden">
        <Button variant="outline" onClick={share}>
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          {t("receipt:whatsapp")}
        </Button>
        <Button variant="outline" onClick={() => void print(paperRef.current, "receipt")}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("receipt:printReceipt")}
        </Button>
        <Button variant={saved ? "primary" : "outline"} onClick={onDone} autoFocus={!!saved} className="max-md:col-span-2">
          <Check className="h-4 w-4" aria-hidden="true" />
          {saved ? t("receipt:newSale") : t("common:done")}
          {saved && <Kbd className="ms-1 border-white/30 bg-white/15 text-white">Enter</Kbd>}
        </Button>
      </div>
      <div className="w-full max-w-md rounded-lg border border-neutral-200 shadow-sm print:border-0 print:shadow-none">
        <ReceiptView ref={paperRef} bill={bill} printerType={printerType} />
      </div>
    </div>
  );
}
