import type { ComputerRow } from "@business-suite/api/admin";
import { timeAgo } from "../lib/format";
import { Badge } from "./ShopStatus";

/** When a computer was last online and, when the shop's work can't be sent from it, since when and why. */
export function LastOnline({ computer: { lastOnlineAt, syncProblem, syncProblemAt } }: { computer: ComputerRow }) {
  return (
    <>
      <span className="block">{timeAgo(lastOnlineAt)}</span>
      {syncProblem && (
        <span className="mt-1 block max-w-sm whitespace-normal">
          <Badge className="bg-danger-50 text-danger-700">Not sending</Badge>
          <span className="mt-1 block text-caption font-normal text-neutral-500">
            Stopped {timeAgo(syncProblemAt).toLowerCase()}. {syncProblem}
          </span>
        </span>
      )}
    </>
  );
}
