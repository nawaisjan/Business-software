import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** A small grey label next to a name or number ("Service", "Varies by branch"). */
export function MutedTag({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 rounded bg-neutral-100 px-1.5 py-0.5 text-micro font-medium text-neutral-600">{children}</span>
  );
}

/** Shown instead of a stock number for a service item (it has no stock). */
export function ServiceTag() {
  const { t } = useTranslation("items");
  return <MutedTag>{t("serviceTag")}</MutedTag>;
}
