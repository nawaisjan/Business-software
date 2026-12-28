import { useQuery } from "@tanstack/react-query";

/** Whether the shop keeps stock per batch and expiry (Settings → Items; plans/research/batches-and-expiry.md). */
export function useTrackBatches(): boolean {
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  return data?.business.trackBatches ?? false;
}
