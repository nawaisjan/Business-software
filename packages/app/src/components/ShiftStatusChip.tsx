import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { cn } from "@business-suite/ui";
import { useCan } from "../lib/use-can";
import { formatTimeLabel } from "../lib/date-range";

/** POS status: is a shift open on this till? Links to the Shift screen to start or close one. */
export function ShiftStatusChip() {
  const { t } = useTranslation("shifts");
  const canManage = useCan("shifts.manage");
  const { data } = useQuery({
    queryKey: ["shifts", "current"],
    queryFn: () => window.api.getCurrentShift(),
    enabled: canManage,
  });
  if (!canManage || !data) return null;
  const { shift } = data;

  return (
    <Link
      to="/shift"
      className={cn(
        "flex shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-caption font-medium",
        shift ? "bg-success-50 text-success-800 hover:bg-success-100" : "bg-warning-50 text-warning-800 hover:bg-warning-100",
      )}
    >
      <span className="flex items-center gap-2">
        <span className={cn("h-2 w-2 rounded-full", shift ? "bg-success-500" : "bg-warning-500")} aria-hidden="true" />
        {shift ? t("chip.open", { time: formatTimeLabel(shift.openedAt) }) : t("chip.none")}
      </span>
      {!shift && <span className="underline">{t("chip.start")}</span>}
    </Link>
  );
}
