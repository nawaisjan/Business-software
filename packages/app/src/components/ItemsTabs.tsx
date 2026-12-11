import { useTranslation } from "react-i18next";
import type { PageTab } from "./PageHeader";
import { useCan } from "../lib/use-can";

/** Items' tabs (plans/research/items-and-stock.md); Reorder needs reports access. */
export function useItemsTabs(): PageTab[] {
  const { t } = useTranslation("items");
  const canReports = useCan("reports.view");
  return [
    { to: "/items", label: t("tabs.products") },
    { to: "/items/stock", label: t("tabs.stock") },
    { to: "/items/transfers", label: t("tabs.transfers") },
    ...(canReports ? [{ to: "/items/reorder", label: t("tabs.reorder") }] : []),
  ];
}
