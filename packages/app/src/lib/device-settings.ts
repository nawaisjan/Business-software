import { useQuery } from "@tanstack/react-query";
import { DEFAULT_DEVICE_SETTINGS } from "@business-suite/core/client";

/** This computer's printer/drawer/scanner settings (defaults until loaded). */
export function useDeviceSettings() {
  const { data } = useQuery({
    queryKey: ["device-settings"],
    queryFn: () => window.api.getDeviceSettings(),
    staleTime: Infinity,
  });
  return data ?? DEFAULT_DEVICE_SETTINGS;
}
