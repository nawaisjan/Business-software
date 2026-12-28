import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  Bell,
  CalendarClock,
  CircleCheck,
  Clock,
  DatabaseBackup,
  HandCoins,
  KeyRound,
  PackageX,
  ReceiptText,
  Trash2,
  Truck,
} from "lucide-react";
import { cn, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { parseAlertsOff } from "@business-suite/core/client";
import { useCan } from "../lib/use-can";
import { useHost } from "../lib/host";
import { useOwnerWithoutRecoveryCode } from "./RecoveryCode";

/** An automatic backup older than this (desktop) is worth a word. */
const BACKUP_STALE_DAYS = 2;
const DAY = 86_400_000;
/** Alerts are worked out live; look again every few minutes while the app is open. */
const REFRESH_MS = 5 * 60_000;

export interface AlertItem {
  key: string;
  to: string;
  text: string;
  icon: LucideIcon;
}

/**
 * What needs attention now (plans/research/notifications.md): the server's alerts (low stock,
 * overdue customers, cheques due — each filtered by the user's role and the owner's switches),
 * plus backup problems on this computer. Shared by the bell and Home.
 */
export function useAlertItems(): { items: AlertItem[]; loading: boolean } {
  const { t } = useTranslation("alerts");
  const host = useHost();
  const canReports = useCan("reports.view");
  const canSettings = useCan("settings.manage");
  const alerts = useQuery({
    queryKey: ["alerts"],
    queryFn: () => window.api.getAlerts(),
    refetchInterval: REFRESH_MS,
  });
  const onboarding = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const backupOn = !parseAlertsOff(onboarding.data?.business?.alertsOff ?? "").includes("backup");
  const backup = useQuery({
    queryKey: ["backup-status"],
    queryFn: () => window.api.getBackupStatus(),
    enabled: host.kind === "desktop" && canSettings && onboarding.isSuccess && backupOn,
    refetchInterval: REFRESH_MS,
  });

  const noRecoveryCode = useOwnerWithoutRecoveryCode();

  const items: AlertItem[] = [];
  if (noRecoveryCode) items.push({ key: "recovery", to: "/settings/staff", icon: KeyRound, text: t("recoveryCode") });
  const a = alerts.data;
  if (a?.cheques)
    items.push({
      key: "cheques",
      to: "/parties/cheques",
      icon: Clock,
      text: t("cheques", {
        count: a.cheques.count,
        amount: formatMoney(a.cheques.amount),
      }),
    });
  if (a?.overdue)
    items.push({
      key: "overdue",
      to: "/reports/ageing",
      icon: HandCoins,
      text: t("overdue", { count: a.overdue.customers }),
    });
  if (a?.transfers)
    items.push({
      key: "transfers",
      to: "/items/transfers?view=incoming",
      icon: Truck,
      text: t("transfers", { count: a.transfers.count }),
    });
  if (a?.lowStock)
    items.push({
      key: "stock",
      to: canReports ? "/items/reorder" : "/items",
      icon: PackageX,
      text: t("lowStock", { count: a.lowStock.count, out: a.lowStock.out }),
    });
  if (a?.expiry)
    items.push({
      key: "expiry",
      to: "/reports/expiry",
      icon: CalendarClock,
      text: [
        a.expiry.expired > 0 && t("expired", { count: a.expiry.expired }),
        a.expiry.soon > 0 && t("expiringSoon", { count: a.expiry.soon }),
      ]
        .filter(Boolean)
        .join(" · "),
    });
  if (a?.fbr)
    items.push({
      key: "fbr",
      to: "/reports/fbr-bills",
      icon: ReceiptText,
      text: [
        a.fbr.problems > 0 && t("fbrProblems", { count: a.fbr.problems }),
        a.fbr.late > 0 && t("fbrLate", { count: a.fbr.late }),
      ]
        .filter(Boolean)
        .join(" · "),
    });
  if (a?.deleted)
    items.push({
      key: "deleted",
      to: "/reports/voids-and-returns",
      icon: Trash2,
      text: t("deletedByStaff", { count: a.deleted.count }),
    });
  const b = backup.isSuccess && backupOn ? backup.data : undefined;
  const staleDays = b?.lastAutomaticAt != null ? Math.floor((Date.now() - b.lastAutomaticAt) / DAY) : 0;
  if (b?.lastError)
    items.push({
      key: "backup",
      to: "/settings/backup",
      icon: DatabaseBackup,
      text: t("backupFailed"),
    });
  else if (staleDays >= BACKUP_STALE_DAYS)
    items.push({
      key: "backup",
      to: "/settings/backup",
      icon: DatabaseBackup,
      text: t("backupOld", { count: staleDays }),
    });
  return { items, loading: alerts.isPending };
}

/** The list itself (Home's "Needs attention"); "all clear" when there is nothing. */
export function AlertList({ items }: { items: AlertItem[] }) {
  if (items.length === 0) return <AllClear />;
  return (
    <ul className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={item.key}>
          <Link
            to={item.to}
            className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 text-body text-warning-800 hover:bg-warning-50"
          >
            <span className="flex items-center gap-2">
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {item.text}
            </span>
            <ArrowRight className="h-4 w-4 shrink-0 rtl:rotate-180" aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function AllClear({ className }: { className?: string }) {
  const { t } = useTranslation("alerts");
  return (
    <p className={cn("flex items-center gap-2 text-body text-success-700", className)}>
      <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
      {t("allClear")}
    </p>
  );
}

/** The bell in the side menu (or the phone's top bar, `inBar`): how many things need attention; opens the list. */
export function AlertsBell({ inBar }: { inBar?: boolean }) {
  const { t } = useTranslation("alerts");
  const { items } = useAlertItems();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("bell", { count: items.length })}
          title={t("bell", { count: items.length })}
          className={
            inBar
              ? "relative flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/15"
              : "relative flex h-9 flex-1 items-center justify-center rounded-lg text-white hover:bg-sidebar-hover"
          }
        >
          <Bell className="h-5 w-5 shrink-0" aria-hidden="true" />
          {items.length > 0 && (
            <span
              aria-hidden="true"
              className={cn(
                "absolute min-w-[1.125rem] rounded-full bg-white px-1 text-micro font-semibold tabular-nums text-accent-700",
                inBar ? "end-1 top-1" : "end-0 top-0",
              )}
            >
              {items.length}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={inBar ? "end" : "start"} className="w-80 max-w-[calc(100vw-1rem)]">
        <p className="px-3 py-2 text-caption font-medium text-neutral-500">{t("title")}</p>
        {items.length === 0 ? (
          <AllClear className="px-3 pb-3" />
        ) : (
          items.map((item) => (
            <DropdownMenuItem key={item.key} asChild>
              <Link to={item.to} className="text-warning-800">
                <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{item.text}</span>
              </Link>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
