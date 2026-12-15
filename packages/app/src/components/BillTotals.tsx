import * as React from "react";
import { Plus } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { formatMoney } from "@business-suite/types";
import type { BillProfit, InvoiceTaxMode, InvoiceTotals } from "@business-suite/core/client";
import { cn, useIsPhone } from "@business-suite/ui";
import { useCan } from "../lib/use-can";

/** The bill's profit is shown while billing only when the owner switched it on and this person can see costs. */
export function useShowBillProfit(): boolean {
  const canSeeCosts = useCan("costs.view");
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  return canSeeCosts && !!data?.business?.showSaleProfit;
}

/** "Profit Rs 600 (12.5%)", or the loss in red; never printed (Settings → Bills). */
export function BillProfitRow({ profit, className }: { profit: BillProfit; className?: string }) {
  const { t } = useTranslation("common");
  const loss = profit.profit < 0;
  // No line has a known cost: say so, never "Rs 0" (it isn't zero, it's unknown).
  if (profit.percent == null && profit.costUnknown > 0) {
    return (
      <p className={cn("w-full text-end text-caption text-neutral-500", className)}>
        {t("billProfit.unknown", { count: profit.costUnknown })}
      </p>
    );
  }
  return (
    <div className={cn("flex w-full flex-col items-end gap-0.5", className)}>
      <div className={cn("flex w-full justify-between text-body", loss ? "text-danger-600" : "text-success-700")}>
        <span>{t(loss ? "billProfit.loss" : "billProfit.profit")}</span>
        <span className="tabular-nums">
          {formatMoney(Math.abs(profit.profit))}
          {profit.percent != null && ` (${Math.abs(profit.percent)}%)`}
        </span>
      </div>
      {profit.costUnknown > 0 && (
        <span className="text-caption text-neutral-500">{t("billProfit.costUnknown", { count: profit.costUnknown })}</span>
      )}
    </div>
  );
}

/**
 * The totals under a bill being entered (Sale, Purchase): subtotal and discount when they
 * differ from the total, sales tax added on top as its own row, or "includes sales tax"
 * under the total when prices include it (plans/research/sales-tax.md). Amounts in paisa.
 * With `discount` (a DiscountInput) the Subtotal and Discount rows always show, the box between label and amount.
 */
export function BillTotals({
  totals,
  taxMode,
  profit,
  discount,
  charges,
  chargesLabel,
}: {
  /** Paisa; calculateInvoiceTotals' for a bill being entered, the saved amounts for an old one. */
  totals: Record<Exclude<keyof InvoiceTotals, "lines">, number>;
  taxMode?: InvoiceTaxMode;
  /** The owner's profit line (see useShowBillProfit); left out otherwise. */
  profit?: BillProfit | null;
  /** The bill discount box (DiscountInput), for a bill being entered. */
  discount?: React.ReactNode;
  /** The extra charges boxes (BillChargesField), for a bill being entered. */
  charges?: React.ReactNode;
  /** What a saved bill's extra charge was for ("Delivery"). */
  chargesLabel?: string | null;
}) {
  const { t } = useTranslation("common");
  // Phones: an unused discount or charge is a "+ Discount" link until tapped, not empty boxes.
  const isPhone = useIsPhone();
  const [opened, setOpened] = React.useState<{ discount?: boolean; charges?: boolean }>({});
  const discountShown = totals.discountAmount > 0 || (!!discount && (!isPhone || !!opened.discount));
  const chargesShown = totals.charges > 0 || (!!charges && (!isPhone || !!opened.charges));
  const link = (key: "discount" | "charges", label: string) => (
    <button
      type="button"
      onClick={() => setOpened((o) => ({ ...o, [key]: true }))}
      className="flex items-center gap-1 rounded-full border border-dashed border-neutral-300 px-3 py-1.5 text-caption font-medium text-neutral-700"
    >
      <Plus className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  );
  const taxOnTop = !!taxMode && !taxMode.pricesIncludeTax && totals.taxAmount > 0;
  const taxIncluded = !!taxMode?.pricesIncludeTax && totals.taxAmount > 0;
  const amountRow = (label: string, paisa: number) =>
    paisa > 0 && (
      <div className={row}>
        <span>{label}</span>
        <span className="tabular-nums">{formatMoney(paisa)}</span>
      </div>
    );
  const row = "flex w-full items-center justify-between gap-3 text-body text-neutral-500";
  // Phones: a row with boxes puts them on a line of their own, under its name and amount.
  const rowWithBoxes = cn(row, "max-sm:flex-wrap max-sm:gap-y-1");
  return (
    <div className="group/totals flex flex-col items-end gap-1.5 max-md:border-t max-md:border-neutral-200 max-md:pt-4">
      {(discount || totals.discountAmount > 0 || taxOnTop || totals.furtherTax > 0 || totals.advanceTax > 0) && (
        <div className={row}>
          <span>{t("subtotal")}</span>
          <span className="tabular-nums">{formatMoney(totals.subtotal)}</span>
        </div>
      )}
      {discountShown && (
        <div className={rowWithBoxes}>
          <span>{t("discount")}</span>
          <span className="flex items-center gap-2 max-sm:contents">
            <span className="empty:hidden max-sm:order-last max-sm:basis-full">{discount}</span>
            <span className={cn("min-w-24 text-end tabular-nums", totals.discountAmount > 0 && "text-neutral-900")}>
              {totals.discountAmount > 0 && "−"}
              {formatMoney(totals.discountAmount)}
            </span>
          </span>
        </div>
      )}
      {taxOnTop && amountRow(t("salesTax"), totals.taxAmount)}
      {amountRow(t("furtherTax"), totals.furtherTax)}
      {chargesShown && (
        <div className={rowWithBoxes}>
          <span>{chargesLabel || t("billCharges.label")}</span>
          <span className="flex items-center gap-2 max-sm:contents">
            <span className="empty:hidden max-sm:order-last max-sm:basis-full">{charges}</span>
            {/* Being entered, its box is the amount. */}
            {!charges && <span className="min-w-24 text-end tabular-nums">{formatMoney(totals.charges)}</span>}
          </span>
        </div>
      )}
      {amountRow(t("advanceTax"), totals.advanceTax)}
      {((discount && !discountShown) || (charges && !chargesShown)) && (
        <div className="flex w-full gap-2 py-1">
          {discount && !discountShown && link("discount", t("discount"))}
          {charges && !chargesShown && link("charges", t("billCharges.label"))}
        </div>
      )}
      {/* With nothing over or under it, the total fills the box to its edge. */}
      <div className="flex w-full justify-between text-headline text-neutral-900 md:first:-mt-4 md:first:rounded-t-lg md:group-last/totals:last:-mb-4 md:group-last/totals:last:rounded-b-lg md:mt-2 md:-mx-4 md:w-auto md:self-stretch md:bg-neutral-50 md:px-4 md:py-2.5 md:ring-1 md:ring-neutral-200">
        <span>{t("total")}</span>
        <span className="tabular-nums">{formatMoney(totals.total)}</span>
      </div>
      {taxIncluded && (
        <p className="text-caption text-neutral-500">{t("includesSalesTax", { amount: formatMoney(totals.taxAmount) })}</p>
      )}
      {profit && <BillProfitRow profit={profit} />}
    </div>
  );
}

/** A bill page: its header already leaves room under itself, so the bill starts right there. */
export const BILL_PAGE = "flex flex-col gap-6 md:gap-4 md:[&>header]:-mb-3";

/**
 * The end of a bill being entered (Sale, Purchase): the less-used fields on the left, and on the
 * right one box with the totals and the payment, its buttons under it. Phones: one column, no box.
 */
export function BillSummary({
  aside,
  actions,
  children,
}: {
  aside: React.ReactNode;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between md:gap-8">
      <div className="flex min-w-0 flex-1 flex-col gap-4">{aside}</div>
      <div className="flex shrink-0 flex-col gap-4 md:w-[26rem]">
        <div className="flex flex-col gap-4 md:rounded-lg md:border md:border-neutral-200 md:p-4">{children}</div>
        <div className="flex gap-2 empty:hidden md:[&>*]:flex-1 max-md:justify-end">{actions}</div>
      </div>
    </div>
  );
}
