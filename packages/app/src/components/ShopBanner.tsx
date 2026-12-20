import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CalendarClock, CircleAlert } from "lucide-react";
import { Button, Modal } from "@business-suite/ui";
import type { ShopStanding } from "@business-suite/api";
import { dayLabel } from "../lib/date-range";
import { useCan } from "../lib/use-can";
import { AppBanner } from "./AppBanner";
import { HowToPay } from "./HowToPay";

/** The trial's end is mentioned on its last three days (0: today is the last). */
const REMIND_FROM_DAYS_LEFT = 2;
const MINUTE = 60_000;

/**
 * For the owner and admins: the trial is about to end, the payment is late, or (on a computer, which
 * keeps selling) the shop is stopped online. Nothing for anyone else, or while all is well.
 */
export function ShopBanner() {
  const { t } = useTranslation("plan");
  const allowed = useCan("settings.manage");
  const [open, setOpen] = React.useState(false);
  const { data: standing } = useQuery({
    queryKey: ["shop-standing"],
    queryFn: () => window.api.getShopStanding(),
    enabled: allowed,
    // Looked at again sooner while the owner waits for it to open.
    refetchInterval: (q) => (q.state.data?.status === "stopped" ? MINUTE : 10 * MINUTE),
  });
  const message = allowed && standing ? messageFor(standing, t) : null;
  if (!standing || !message) return null;
  const { status } = standing;
  return (
    <>
      <AppBanner
        tone={status === "trial" ? "info" : status === "late" ? "warning" : "danger"}
        icon={status === "trial" ? CalendarClock : CircleAlert}
        action={
          <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
            {t("howToPay")}
          </Button>
        }
      >
        {message}
      </AppBanner>
      <Modal open={open} onOpenChange={setOpen} title={t("howToPay")} description={message}>
        <HowToPay standing={standing} />
      </Modal>
    </>
  );
}

function messageFor(standing: ShopStanding, t: (key: string, values?: Record<string, unknown>) => string): string | null {
  const { status, lastDay, daysLeft, worksUntil } = standing;
  if (status === "trial" && lastDay && daysLeft != null && daysLeft <= REMIND_FROM_DAYS_LEFT)
    return daysLeft === 0 ? t("trialToday") : t("trialEnds", { date: dayLabel(lastDay) });
  if (status === "late" && lastDay)
    return worksUntil ? t("lateUntil", { date: dayLabel(worksUntil) }) : t("late", { date: dayLabel(lastDay) });
  if (status === "stopped") return t("stoppedTill");
  return null;
}
