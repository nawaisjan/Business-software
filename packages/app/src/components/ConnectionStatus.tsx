import * as React from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Cloud, CloudOff, RefreshCw } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, cn } from "@business-suite/ui";
import type { SyncStatus } from "@business-suite/api";
import { useHost, useOnline } from "../lib/host";
import { formatTimeLabel } from "../lib/date-range";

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

/** Desktop: the till's sync, only once the shop is online. Opens the details with "Sync now". */
function TillSyncBadge({ className }: { className?: string }) {
  const { t } = useTranslation("common");
  const { data: status, refetch } = useSyncStatus();
  const [busy, setBusy] = React.useState(false);
  if (!status || status.mode !== "online") return null;
  const bad = status.state === "problem" || status.state === "removed";
  const Icon = bad ? AlertTriangle : status.state === "offline" ? CloudOff : status.state === "syncing" ? RefreshCw : Cloud;
  async function syncNow() {
    setBusy(true);
    try {
      await window.api.syncNow();
      await refetch();
    } finally {
      setBusy(false);
    }
  }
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
              : status.state === "offline"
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
          {status.message && <p className="text-caption text-danger-700">{status.message}</p>}
          <p className="text-caption text-neutral-600">
            {status.lastSyncedAt ? t("sync.lastSynced", { time: formatTimeLabel(status.lastSyncedAt) }) : t("sync.neverSynced")}
            {" · "}
            {t("sync.waiting", { count: status.waiting })}
          </p>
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
/** `inBar`: on the phone's coloured top bar. */
export function ConnectionBadge({ className, inBar }: { className?: string; inBar?: boolean }) {
  const { t } = useTranslation("common");
  const { connection } = useHost();
  const online = useOnline();
  if (!connection) return <TillSyncBadge className={className} />;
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

/** Web, while the server can't be reached: what that means for the work on screen. */
export function OfflineBanner() {
  const { t } = useTranslation("common");
  const online = useOnline();
  if (online) return null;
  return (
    <p
      role="alert"
      className="mb-4 flex items-center gap-2 rounded-lg border border-danger-200 bg-danger-50 px-4 py-2.5 text-body text-danger-800 md:mb-6 print:hidden"
    >
      <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      {t("connection.offlineBanner")}
    </p>
  );
}
