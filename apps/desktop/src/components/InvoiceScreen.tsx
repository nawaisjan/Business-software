import * as React from "react";
import { useTranslation } from "react-i18next";
import { Printer, FileDown, Check } from "lucide-react";
import { Button } from "@business-suite/ui";
import { InvoiceView, type InvoiceViewProps } from "./InvoiceView";

/**
 * Same full-page-replacement + print:hidden pattern as ReceiptScreen — this is the
 * proper A4 invoice a customer keeps, shown after a regular New Sale saves (POS's
 * quick thermal/A4 receipt is a separate, compact layout for over-the-counter use).
 */
export function InvoiceScreen({ invoice, onDone }: { invoice: InvoiceViewProps; onDone: () => void }) {
  const { t } = useTranslation(["invoice", "common"]);
  const [savedPath, setSavedPath] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  async function handleSavePdf() {
    setSaving(true);
    setSavedPath(null);
    try {
      const path = await window.api.savePdfInvoice(`Invoice-${invoice.invoiceNumber}.pdf`);
      setSavedPath(path);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex w-full max-w-2xl items-center justify-between print:hidden">
        <div>
          {savedPath && <p className="text-caption text-success-600">{t("invoice:savedTo", { path: savedPath })}</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onDone}>
            <Check className="h-4 w-4" aria-hidden="true" />
            {t("common:done")}
          </Button>
          <Button variant="outline" isLoading={saving} onClick={handleSavePdf}>
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {t("common:savePdf")}
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            {t("invoice:printInvoice")}
          </Button>
        </div>
      </div>
      <div className="w-full max-w-2xl rounded-lg border border-neutral-200 shadow-sm print:border-0 print:shadow-none">
        <InvoiceView {...invoice} />
      </div>
    </div>
  );
}
