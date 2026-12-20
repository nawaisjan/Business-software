import { cn } from "@business-suite/ui";
import type { ShopRow, ShopStatus } from "@business-suite/api/admin";
import { formatDay, STATUS_LABEL, timeLeft } from "../lib/format";

const TONE: Record<ShopStatus, string> = {
  active: "bg-success-50 text-success-700",
  trial: "bg-info-50 text-info-700",
  late: "bg-warning-50 text-warning-700",
  stopped: "bg-danger-50 text-danger-700",
};

export function Badge({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full bg-neutral-100 px-2 py-0.5 text-caption font-medium text-neutral-600",
        className,
      )}
    >
      {children}
    </span>
  );
}

export const StatusBadge = ({ status }: { status: ShopStatus }) => <Badge className={TONE[status]}>{STATUS_LABEL[status]}</Badge>;

/** The last day of the trial or paid time, and how far it is. */
export function EndDay({ shop }: { shop: Pick<ShopRow, "lastDay" | "daysLeft" | "status"> }) {
  if (!shop.lastDay) return <span className="text-neutral-500">No end day</span>;
  const left = timeLeft(shop);
  return (
    <span className="whitespace-nowrap">
      {formatDay(shop.lastDay)}
      {left && (
        <span className={cn("ms-2 text-caption", shop.status === "late" ? "text-warning-700" : "text-neutral-500")}>{left}</span>
      )}
    </span>
  );
}
