import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Clock, Cloud, CloudOff, RefreshCw } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, cn } from "@business-suite/ui";
import type { SyncStatus } from "@business-suite/api";
import { clockIsWrong, clockOffset, now, onClockChange, setClock } from "@business-suite/types";
import { useHost, useOnline } from "../lib/host";
import { DAY_MS, formatLastTime } from "../lib/date-range";
import { AppBanner } from "./AppBanner";

/**
 * This computer's sync with the shop online (desktop; plans/research/sync-engine.md, B5). Checked
 * often while something is moving, and when changes from elsewhere arrive every screen refreshes.
 */
export function useSyncStatus() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["sync-status"],
    queryFn: () => window.api.getSyncStatus(),
    refetchInterval: (q) => {
      const data = q.state.data;
      return data?.mode === "browser" ? false : data?.state === "syncing" || data?.upload || data?.download ? 2_000 : 8_000;
    },
  });
  const received = query.data?.received ?? 0;
  const seen = React.useRef(received);
  React.useEffect(() => {
    if (received > seen.current) void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "sync-status" });
    seen.current = received;
  }, [received, queryClient]);
  return query;
}

/** Everything saved: green on both the desktop and the web, so it reads at a glance on the coloured side menu. */
const SYNCED_PILL = "bg-success-600 text-white";

/** What the badge says, in a few words. */
function syncLabel(status: SyncStatus, t: (key: string, values?: Record<string, unknown>) => string): string {
  if (status.upload)
    return t("sync.uploading", { percent: Math.floor((status.upload.sent / Math.max(status.upload.total, 1)) * 100) });
  if (status.state === "offline") return status.waiting ? t("sync.offlineWaiting", { count: status.waiting }) : t("sync.offline");
  return t(`sync.state.${status.state}`);
}

/** Nothing to look at: saved online, or saving the last few changes right now. */
const syncFine = (status: SyncStatus) => (status.state === "synced" || status.state === "syncing") && !status.upload;

function useSyncNow(refetch: () => Promise<unknown>) {
  const [busy, setBusy] = React.useState(false);
  async function syncNow() {
    setBusy(true);
    try {
      await window.api.syncNow();
      await refetch();
    } finally {
      setBusy(false);
    }
  }
  return { busy, syncNow };
}

/** What went wrong, when it last synced and what still waits. */
function SyncDetails({ status }: { status: SyncStatus }) {
  const { t } = useTranslation("common");
  return (
    <>
      {status.message && <p className="text-caption text-danger-700">{status.message}</p>}
      <p className="text-caption text-neutral-600">
        {status.lastSyncedAt ? t("sync.lastSynced", { time: formatLastTime(status.lastSyncedAt) }) : t("sync.neverSynced")}
        {" · "}
        {t("sync.waiting", { count: status.waiting })}
      </p>
    </>
  );
}

/** Desktop: the till's sync, only once the shop is online. Opens the details with "Sync now". */
function TillSyncBadge({ className, onlyProblems }: { className?: string; onlyProblems?: boolean }) {
  const { t } = useTranslation("common");
  const { data: status, refetch } = useSyncStatus();
  const { busy, syncNow } = useSyncNow(refetch);
  if (!status || status.mode !== "online" || (onlyProblems && syncFine(status))) return null;
  const bad = status.state === "problem" || status.state === "removed";
  const Icon = bad
    ? AlertTriangle
    : status.state === "offline" || status.state === "paused"
      ? CloudOff
      : status.state === "syncing"
        ? RefreshCw
        : Cloud;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={t("sync.details")}
          className={cn(
            "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-micro font-medium",
            bad
              ? "bg-danger-600 text-white"
              : status.state === "offline" || status.state === "paused"
                ? "bg-warning-500 text-white"
                : status.state === "synced" && !status.upload
                  ? `${SYNCED_PILL} hover:bg-success-700`
                  : "text-sidebar-muted hover:bg-sidebar-hover",
            className,
          )}
        >
          <Icon
            className={cn("h-3.5 w-3.5 shrink-0", status.state === "syncing" && "motion-safe:animate-spin")}
            aria-hidden="true"
          />
          <span className="truncate" aria-live="polite">
            {syncLabel(status, t)}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80 p-3">
        <div className="flex flex-col gap-2 text-body">
          <p className="font-medium text-neutral-900">{syncLabel(status, t)}</p>
          <SyncDetails status={status} />
          <div className="flex items-center justify-between gap-2">
            <Link to="/settings/online" className="text-caption font-medium text-accent-700 hover:underline">
              {t("sync.settings")}
            </Link>
            <Button size="sm" variant="secondary" isLoading={busy} disabled={status.state === "removed"} onClick={syncNow}>
              {t("sync.now")}
            </Button>
          </div>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Web: whether the server answers. Desktop: its sync with the shop online, once it is online. */
/** `inBar`: on the phone's coloured top bar. `onlyProblems`: nothing while all is well (the side menu, which has its dot). */
export function ConnectionBadge({
  className,
  inBar,
  onlyProblems,
}: {
  className?: string;
  inBar?: boolean;
  onlyProblems?: boolean;
}) {
  const { t } = useTranslation("common");
  const { connection } = useHost();
  const online = useOnline();
  if (!connection) return <TillSyncBadge className={className} onlyProblems={onlyProblems} />;
  if (onlyProblems && online) return null;
  const Icon = online ? Cloud : CloudOff;
  return (
    <span
      role="status"
      title={online ? t("connection.onlineHint") : t("connection.offlineHint")}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-micro font-medium",
        inBar
          ? online
            ? "bg-white/15 text-white"
            : "bg-white text-danger-700"
          : online
            ? SYNCED_PILL
            : "bg-danger-600 text-white",
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {online ? t("connection.online") : t("connection.offline")}
    </span>
  );
}

/** The connection in a word and whether all is well; null on a computer that works without the online shop. */
export function useConnectionSummary(): { label: string; fine: boolean } | null {
  const { t } = useTranslation("common");
  const { connection } = useHost();
  const online = useOnline();
  const { data: status } = useSyncStatus();
  if (connection) return { label: t(online ? "connection.online" : "connection.offline"), fine: online };
  if (status?.mode !== "online") return null;
  return { label: syncLabel(status, t), fine: syncFine(status) };
}

export function ConnectionDot({ fine, className }: { fine: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("h-2 w-2 shrink-0 rounded-full", fine ? "bg-success-500" : "bg-danger-600", className)}
    />
  );
}

/** The connection inside the side menu's Settings menu; on the desktop also the last sync and "Sync now". */
export function ConnectionMenuSection() {
  const { t } = useTranslation("common");
  const { kind } = useHost();
  const summary = useConnectionSummary();
  const { data: status, refetch } = useSyncStatus();
  const { busy, syncNow } = useSyncNow(refetch);
  if (!summary) return null;
  const till = kind === "desktop" ? status : undefined;
  return (
    <>
      <div className="flex flex-col gap-0.5 px-3 pb-2" aria-live="polite">
        <p className="flex items-center gap-2 text-caption text-neutral-700">
          <ConnectionDot fine={summary.fine} />
          {summary.label}
        </p>
        {till && <SyncDetails status={till} />}
      </div>
      {till && (
        <DropdownMenuItem
          disabled={busy || till.state === "removed"}
          onSelect={(e) => {
            // Stays open, so the new sync time is seen.
            e.preventDefault();
            void syncNow();
          }}
        >
          <RefreshCw className={cn("h-4 w-4 text-neutral-400", busy && "motion-safe:animate-spin")} aria-hidden="true" />
          {t("sync.now")}
        </DropdownMenuItem>
      )}
    </>
  );
}

/** A computer that couldn't sync for this long is asked to connect: until then it's an ordinary internet cut. */
const REMIND_AFTER_DAYS = 7;

/** Desktop: this computer hasn't reached the shop online for a week or more. (Paused has its own banner.) */
export function SyncReminder() {
  const { t } = useTranslation("common");
  const { data: status, refetch } = useSyncStatus();
  const { busy, syncNow } = useSyncNow(refetch);
  if (!status?.lastSyncedAt || (status.failure !== "offline" && status.failure !== "problem")) return null;
  const days = Math.floor((now() - status.lastSyncedAt) / DAY_MS);
  if (days < REMIND_AFTER_DAYS) return null;
  return (
    <AppBanner
      tone="warning"
      icon={CloudOff}
      action={
        <Button size="sm" variant="secondary" isLoading={busy} onClick={syncNow}>
          {t("sync.remind.tryNow")}
        </Button>
      }
    >
      {t(`sync.remind.${status.failure}`, { days })}
    </AppBanner>
  );
}

/**
 * This computer's clock is wrong (plans/research/computer-clock.md). Dates follow the server's clock
 * once it has answered; the web learns it from every reply, the desktop's screens from its main process.
 */
export function ClockBanner() {
  const { t } = useTranslation("common");
  const { offset, wrong: wrongThere } = useSyncStatus().data?.clock ?? {};
  React.useEffect(() => {
    if (offset !== undefined) setClock(offset, !!wrongThere);
  }, [offset, wrongThere]);
  const wrong = React.useSyncExternalStore(onClockChange, clockIsWrong);
  const corrected = React.useSyncExternalStore(onClockChange, clockOffset) !== 0;
  if (!wrong) return null;
  return (
    <AppBanner tone="warning" icon={Clock}>
      {t(corrected ? "sync.clock.wrong" : "sync.clock.wentBack")}
    </AppBanner>
  );
}

/** Web, while the server can't be reached: what that means for the work on screen. */
export function OfflineBanner() {
  const { t } = useTranslation("common");
  const online = useOnline();
  if (online) return null;
  return (
    <AppBanner tone="danger" icon={CloudOff}>
      {t("connection.offlineBanner")}
    </AppBanner>
  );
}
