import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { hasPermission } from "@business-suite/core/client";
import { useSessionStore } from "./session-store";
import { useHost } from "./host";
import { useErrorToast } from "./use-error-toast";

/**
 * The branch this till works at, once there is more than one (plans/research/branches.md). On the
 * web, people who work across all branches can switch the branch this browser works for.
 */
export function useWorkingBranch() {
  const user = useSessionStore((s) => s.user);
  const { kind } = useHost();
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const multi = (status?.branchCount ?? 1) > 1;
  const canSwitch =
    multi && kind === "web" && !user?.branchId && hasPermission(user?.role, "warehouses.manage") && status?.deviceId;
  const { data: branches = [] } = useQuery({
    queryKey: ["branches"],
    queryFn: () => window.api.listBranches(),
    enabled: !!canSwitch,
  });
  const switchTo = useMutation({
    mutationFn: (branchId: string) => window.api.setDeviceBranch({ deviceId: status!.deviceId!, branchId }),
    onSuccess: () => void queryClient.invalidateQueries(),
    onError: (e) => showError(e),
  });
  return {
    name: multi ? status?.branch.name : undefined,
    others: canSwitch ? branches.filter((b) => b.archivedAt == null && b.id !== status?.branchId) : [],
    switchTo: (id: string) => switchTo.mutate(id),
  };
}
