import * as React from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "@business-suite/ui";
import { ipcErrorMessage } from "./errors";

/**
 * The one way to report a failed action: an error toast whose description is the cleaned
 * backend message. Title defaults to "Couldn't save".
 *   const showError = useErrorToast();
 *   useMutation({ ..., onError: (e) => showError(e) })
 */
export function useErrorToast() {
  const toast = useToast();
  const { t } = useTranslation("common");
  return React.useCallback(
    (error: unknown, title: string = t("feedback.saveFailed")) => {
      toast.error(title, { description: ipcErrorMessage(error) });
    },
    [toast, t],
  );
}
