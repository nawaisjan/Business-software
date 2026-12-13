import { useQuery } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import type { TaxType } from "@business-suite/db";
import {
  extraTaxRates,
  lineTaxRule,
  type InvoiceExtraTaxes,
  type InvoiceTaxMode,
  type TaxRule,
} from "@business-suite/core/client";

/** "Standard (18%)", "Exempt": how a tax type reads in a list or picker. */
export function taxTypeLabel(t: TFunction, type: Pick<TaxType, "name" | "rate" | "kind">): string {
  return type.kind === "exempt" ? type.name : t("settings:tax.typeWithRate", { name: type.name, rate: type.rate / 100 });
}

/**
 * How bills on this screen charge sales tax, for the live totals (core works it out again from
 * the database when saving). No mode and no rules while the shop doesn't charge sales tax.
 */
export function useBillTax(): {
  mode: InvoiceTaxMode | undefined;
  ruleFor: (taxTypeId: string | null | undefined) => TaxRule | null;
  /** Further tax and 236H for this customer (none for a walk-in). */
  extraFor: (customer: { strn?: string | null; advanceTax?: boolean } | null) => InvoiceExtraTaxes;
} {
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const business = status?.business;
  const enabled = business?.salesTaxEnabled ?? false;
  const { data: types = [] } = useQuery({ queryKey: ["tax-types"], queryFn: () => window.api.listTaxTypes(), enabled });
  return {
    mode: enabled ? { pricesIncludeTax: business!.pricesIncludeTax } : undefined,
    ruleFor: (taxTypeId) => (enabled ? lineTaxRule(taxTypeId, types) : null),
    extraFor: (customer) => (business ? extraTaxRates(business, customer) : {}),
  };
}
