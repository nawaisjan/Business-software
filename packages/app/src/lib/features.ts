import { useQuery } from "@tanstack/react-query";
import type { ShopFeature } from "@business-suite/core/client";

/** Whether the shop has a feature switched on (Settings → Features; plans/research/shop-types.md). */
export function useFeature(feature: ShopFeature): boolean {
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  return data?.business[feature] ?? false;
}
