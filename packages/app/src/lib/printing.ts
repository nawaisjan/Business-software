import * as React from "react";
import { useTranslation } from "react-i18next";
import { labelSizeMm, type LabelSize } from "@business-suite/core/client";
import { useDeviceSettings } from "./device-settings";
import { useErrorToast } from "./use-error-toast";

export type PrintKind = "receipt" | "label";

const PX_PER_MM = 96 / 25.4;

/**
 * Prints a paper element (receipt, X/Z report, labels) on this computer's printer for that
 * kind, without the dialog; with no printer chosen it opens the normal print dialog
 * (plans/research/hardware.md). Screens already hide everything but the paper when printing.
 */
export function usePrint() {
  const { t } = useTranslation("common");
  const settings = useDeviceSettings();
  const showError = useErrorToast();

  return React.useCallback(
    /** labelSize: the size picked on the labels screen (else this computer's setting). */
    async (
      element: HTMLElement | null,
      kind: PrintKind,
      copies = kind === "receipt" ? settings.receiptCopies : 1,
      labelSize?: LabelSize,
    ) => {
      const printer = kind === "receipt" ? settings.receiptPrinter : settings.labelPrinter;
      const label = kind === "label" ? labelSizeMm(labelSize ?? settings.labelSize) : null;
      // A4 label sheets go through the dialog (an office printer picks its own paper).
      if (!printer || !element || (kind === "label" && !label)) {
        window.print();
        return;
      }
      // One label per page on a roll; a receipt is exactly as long as its content.
      const widthMm = label ? label.width : settings.receiptWidth;
      const heightMm = label ? label.height : element.getBoundingClientRect().height / PX_PER_MM + 4;
      try {
        await window.api.printSilently({ deviceName: printer, widthMm, heightMm, copies });
      } catch (e) {
        showError(e, t("printFailed"));
      }
    },
    [settings, showError, t],
  );
}
