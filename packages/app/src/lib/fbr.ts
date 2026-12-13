import { useQuery } from "@tanstack/react-query";
import type { FbrLookupInput, FbrOption } from "@business-suite/core";
import { useHost } from "./host";

/** Whether the shop has started with FBR (testing or sending): its FBR boxes show from then on. */
export function useFbrOn(): boolean {
  const { data } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  return (data?.business.fbrMode ?? "off") !== "off";
}

/**
 * One of FBR's lists for suggestions. Read through the online shop's server (it has the key), so
 * a desktop gets none and the boxes take typing alone. A failed read just means no suggestions.
 */
export function useFbrList(list: Extract<FbrLookupInput["list"], "hsCodes" | "units" | "saleTypes">): FbrOption[] {
  const { kind } = useHost();
  const on = useFbrOn();
  const { data } = useQuery({
    queryKey: ["fbr-list", list],
    queryFn: () => window.api.fbrLookup({ list }),
    enabled: on && kind === "web",
    staleTime: 60 * 60_000,
    retry: false,
  });
  return data ?? [];
}
