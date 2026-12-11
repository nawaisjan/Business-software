import * as React from "react";
import { useTranslation } from "react-i18next";
import { ToastProvider } from "@business-suite/ui";

/** ToastProvider with translated labels. Mounted once in main.tsx. */
export function AppToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation("common");
  return (
    <ToastProvider closeLabel={t("dismiss")} regionLabel={t("feedback.notifications")}>
      {children}
    </ToastProvider>
  );
}
