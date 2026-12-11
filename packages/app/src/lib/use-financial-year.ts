import { useQuery } from "@tanstack/react-query";

/** The month the shop's financial year starts (1–12; July by default in Pakistan). */
export function useFinancialYearStartMonth(): number {
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  return data?.business.financialYearStartMonth ?? 7;
}
