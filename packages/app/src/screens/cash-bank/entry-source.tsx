import * as React from "react";
import { useNavigate } from "react-router-dom";
import type { TFunction } from "i18next";
import type { AccountEntrySource } from "@business-suite/core";
import { PurchaseDetailDrawer, SaleDetailDrawer } from "../../components/DocumentDrawers";

/** What an account entry says it was; a starting balance is saved as a code, not words. */
export function entryReason(t: TFunction, row: { refType: string | null; reason: string }): string {
  return row.refType === "account" ? t("cashBank:statement.startingBalance") : row.reason;
}

/**
 * Opening what an account entry came from (statement and Money book): a sale or purchase bill in a
 * side drawer, the party's khata, or the Expenses / Shift page. Render `drawers` once on the page.
 */
export function useEntrySource() {
  const navigate = useNavigate();
  const [saleId, setSaleId] = React.useState<string | null>(null);
  const [purchaseId, setPurchaseId] = React.useState<string | null>(null);

  const canOpen = (source: AccountEntrySource | null) =>
    !!source && (source.id != null || source.opens === "expenses" || source.opens === "shift");

  function open(source: AccountEntrySource | null) {
    if (!source || !canOpen(source)) return;
    if (source.opens === "sale") setSaleId(source.id);
    else if (source.opens === "purchase") setPurchaseId(source.id);
    else if (source.opens === "party") navigate(`/parties?party=${source.id}`);
    else navigate(`/${source.opens}`);
  }

  const drawers = (
    <>
      <SaleDetailDrawer saleId={saleId} onClose={() => setSaleId(null)} />
      <PurchaseDetailDrawer purchaseId={purchaseId} onClose={() => setPurchaseId(null)} />
    </>
  );
  return { open, canOpen, drawers };
}
