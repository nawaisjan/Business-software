import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { DeleteReasonInput, StockMoveRow } from "@business-suite/core";
import { DeleteDialog, ENTRY_DELETE_REASONS, useDeleteEffectLines } from "./DeleteDialog";
import { ipcErrorMessage } from "../lib/errors";

/**
 * Delete a stock in/out later (plans/research/bills.md "Deleted bills", step 4): the stock goes
 * back, and stock already sold follows the shop's below-zero setting.
 */
export function StockDeleteDialog({
  row,
  onClose,
  onConfirm,
  isLoading,
  error,
}: {
  row: StockMoveRow | null;
  onClose: () => void;
  onConfirm: (why: DeleteReasonInput) => void;
  isLoading: boolean;
  error: string | null;
}) {
  const { t } = useTranslation("items");
  const effectLines = useDeleteEffectLines();
  const check = useQuery({
    queryKey: ["items", "stock-delete-check", row?.id],
    queryFn: () => window.api.checkStockAdjustmentDelete(row!.id),
    enabled: !!row,
  });
  const came = (row?.changeQty ?? 0) > 0;
  const qty = Math.abs(row?.changeQty ?? 0);
  return (
    <DeleteDialog
      open={row !== null}
      title={row ? t(came ? "deleteStock.titleIn" : "deleteStock.titleOut", { count: qty, name: row.itemName }) : ""}
      changes={
        row && check.data
          ? [
              t(came ? "deleteStock.comesOut" : "deleteStock.comesBack", { count: qty, name: row.itemName }),
              ...effectLines(check.data),
            ]
          : undefined
      }
      reasons={ENTRY_DELETE_REASONS}
      blocked={check.data?.blocked ?? null}
      isLoading={isLoading || check.isLoading}
      error={error ?? (check.error ? ipcErrorMessage(check.error) : null)}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
