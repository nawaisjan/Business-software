import * as React from "react";
import { useTranslation } from "react-i18next";
import type { Bill } from "../lib/bill";
import { InvoiceView } from "./InvoiceView";
import { DocumentShell } from "./DocumentShell";

const FILE_PREFIX: Record<Bill["kind"], string> = {
  invoice: "Invoice",
  creditNote: "Credit-note",
  debitNote: "Debit-note",
};

/**
 * The proper A4 invoice a customer keeps, shown after a regular New Sale saves (POS's quick
 * thermal/A4 receipt is a separate, compact layout for over-the-counter use).
 */
export function InvoiceScreen({
  invoice,
  onDone,
  extraAction,
}: {
  invoice: Bill;
  onDone: () => void;
  /** e.g. "Exchange" after a credit note. */
  extraAction?: React.ReactNode;
}) {
  const { t } = useTranslation(["invoice", "common"]);
  return (
    <DocumentShell
      fileName={`${FILE_PREFIX[invoice.kind]}-${invoice.number}.pdf`}
      onDone={onDone}
      printLabel={invoice.kind === "invoice" ? t("invoice:printInvoice") : t("common:print")}
      actions={extraAction}
    >
      <InvoiceView bill={invoice} />
    </DocumentShell>
  );
}
