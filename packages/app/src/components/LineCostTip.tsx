import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { InfoTip, cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { useCan } from "../lib/use-can";

/**
 * Whether bill lines show the ⓘ cost tip on this screen (plans/research/cost-while-billing.md):
 * the owner switched it on for Sale and/or POS, and this person may see costs (others never
 * receive costs from the backend at all).
 */
export function useCostTip(screen: "sale" | "pos"): boolean {
  const canSeeCosts = useCan("costs.view");
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const business = data?.business;
  return canSeeCosts && !!(screen === "sale" ? business?.costHintOnSale : business?.costHintOnPos);
}

export interface LineCost {
  /** Paisa per base unit (average cost, else the purchase price); null = not known. */
  cost: number | null | undefined;
  /** Base units in one of the line's pack (1 without a pack). */
  factor: number;
  /** Base units on the line. */
  baseQty: number;
  /** The line's total, paisa. */
  amount: number;
}

/**
 * "Cost price Rs 350" and the line's profit (or loss): stacked in the dark tip, on one line
 * in the light panel of a tapped POS line (touch screens have no hover).
 */
export function LineCostText({ cost, factor, baseQty, amount, inline }: LineCost & { inline?: boolean }) {
  const { t } = useTranslation("common");
  if (cost == null) return <>{t("costTip.unknown")}</>;
  const profit = amount - cost * baseQty;
  const loss = inline ? "font-semibold text-danger-700" : "font-semibold text-danger-300";
  return (
    <span className={cn("tabular-nums", inline ? "inline-flex flex-wrap gap-x-3" : "flex flex-col gap-0.5")}>
      <span>{t("costTip.cost", { amount: formatMoney(cost * factor) })}</span>
      <span className={profit < 0 ? loss : undefined}>
        {profit < 0 ? t("costTip.loss", { amount: formatMoney(-profit) }) : t("costTip.profit", { amount: formatMoney(profit) })}
      </span>
    </span>
  );
}

/** The ⓘ next to a bill line: red when the line sells below cost. */
export function LineCostTip({ name, interactive, ...line }: LineCost & { name: string; interactive?: boolean }) {
  const { t } = useTranslation("common");
  const loss = line.cost != null && line.amount < line.cost * line.baseQty;
  return (
    <InfoTip label={t("costTip.label", { name })} tone={loss ? "danger" : "neutral"} interactive={interactive}>
      <LineCostText {...line} />
    </InfoTip>
  );
}
