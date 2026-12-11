import { useQuery } from "@tanstack/react-query";

const useStatus = () => useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() }).data;

/** How many open branches the business has (1 until a second is added): branch-only UI hides at 1. */
export function useBranchCount(): number {
  return useStatus()?.branchCount ?? 1;
}

/** This till's branch (null until loaded). */
export function useHereBranchId(): string | null {
  return useStatus()?.branchId ?? null;
}
