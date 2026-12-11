import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast, type ToastAction } from "@business-suite/ui";
import { invalidateBusinessData } from "./invalidate";
import { useErrorToast } from "./use-error-toast";

/**
 * Builds a toast's "Undo" action: runs the reversal, refreshes business data, then confirms
 * with `doneMessage` (or shows "Couldn't undo"). The toast closes on click, so it runs once.
 *   toast.success("Stock updated", { action: undoAction(() => window.api.undoStockMovement(ids), "Stock change undone") })
 */
export function useUndoAction() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const { t } = useTranslation("common");

  return (run: () => Promise<unknown>, doneMessage: string): ToastAction => ({
    label: t("undo"),
    onClick: () => {
      run()
        .then(() => {
          invalidateBusinessData(queryClient);
          toast.success(doneMessage);
        })
        .catch((e: unknown) => showError(e, t("feedback.undoFailed")));
    },
  });
}
