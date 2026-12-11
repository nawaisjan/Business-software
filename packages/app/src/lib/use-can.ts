import { hasPermission, type Permission } from "@business-suite/core/client";
import { useSessionStore } from "./session-store";

/** Whether the logged-in user may do something — for hiding actions the backend would refuse. */
export function useCan(permission: Permission): boolean {
  const role = useSessionStore((s) => s.user?.role);
  return hasPermission(role, permission);
}
