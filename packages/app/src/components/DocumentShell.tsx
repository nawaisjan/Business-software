import * as React from "react";
import { useTranslation } from "react-i18next";
import { Printer, FileDown, Check } from "lucide-react";
import { Button } from "@business-suite/ui";
import { useErrorToast } from "../lib/use-error-toast";

/**
 * A printable A4 document shown full page (invoice, khata statement, collection list): Done,
 * Save PDF and Print above it, hidden on paper. Save PDF captures exactly what's on screen.
 */
export function DocumentShell({
  fileName,
  onDone,
  printLabel,
  actions,
  onPdfSaved,
  children,
}: {
  /** Suggested PDF file name. */
  fileName: string;
  onDone: () => void;
  printLabel?: string;
  /** Extra buttons before Done (e.g. "Exchange", "Send on WhatsApp"). */
  actions?: React.ReactNode;
  /** After a PDF is saved (not when the save dialog is cancelled). */
  onPdfSaved?: (path: string) => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation(["invoice", "common"]);
  const showError = useErrorToast();
  const [savedPath, setSavedPath] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  async function handleSavePdf() {
    setSaving(true);
    setSavedPath(null);
    try {
      const path = await window.api.savePdf(fileName);
      setSavedPath(path);
      if (path) onPdfSaved?.(path);
    } catch (e) {
      showError(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 print:hidden">
        <div>{savedPath && <p className="text-caption text-success-600">{t("invoice:savedTo", { path: savedPath })}</p>}</div>
        <div className="flex flex-wrap gap-2">
          {actions}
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
            {printLabel ?? t("common:print")}
          </Button>
        </div>
      </div>
      <div className="w-full max-w-2xl rounded-lg border border-neutral-200 bg-white shadow-sm print:max-w-none print:border-0 print:shadow-none">
        {children}
      </div>
    </div>
  );
}
