import { ConfirmDialog } from "@business-suite/ui";
import type { ComputerRow } from "@business-suite/api/admin";
import { errorText, useChange } from "../lib/api";

export function RemoveComputer({ computer, onClose }: { computer: ComputerRow; onClose: () => void }) {
  const remove = useChange("computerRemove", { done: `${computer.name} removed`, onSuccess: onClose });
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${computer.name}?`}
      description={
        computer.browser
          ? "This browser is signed out. The owner can sign in again with the password."
          : "It stops sending and getting changes. Nothing on it is deleted, and it can still sell. The owner can connect it again with the password."
      }
      confirmLabel="Remove"
      cancelLabel="Back"
      onConfirm={() => remove.mutate({ deviceId: computer.id })}
      isLoading={remove.isPending}
      error={remove.error && errorText(remove.error)}
    />
  );
}
