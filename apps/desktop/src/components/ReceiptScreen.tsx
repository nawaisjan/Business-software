import { useTranslation } from "react-i18next";
import { Printer, Check } from "lucide-react";
import { Button } from "@business-suite/ui";
import { ReceiptView, type ReceiptViewProps } from "./ReceiptView";

/**
 * Replaces the calling screen's own render output while a receipt is up — same
 * print:hidden-on-chrome pattern as ReportShell, just without a Modal portal in the
 * way. A Radix Dialog portal would leave the screen underneath still in the DOM,
 * which would print alongside (or instead of) the receipt.
 */
export function ReceiptScreen({ receipt, onDone }: { receipt: ReceiptViewProps; onDone: () => void }) {
  const { t } = useTranslation(["receipt", "common"]);
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex w-full max-w-md justify-end gap-2 print:hidden">
        <Button variant="outline" onClick={onDone}>
          <Check className="h-4 w-4" aria-hidden="true" />
          {t("common:done")}
        </Button>
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("receipt:printReceipt")}
        </Button>
      </div>
      <div className="w-full max-w-md rounded-lg border border-neutral-200 shadow-sm print:border-0 print:shadow-none">
        <ReceiptView {...receipt} />
      </div>
    </div>
  );
}
