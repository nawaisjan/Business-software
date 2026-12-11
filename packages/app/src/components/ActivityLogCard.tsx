import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { History } from "lucide-react";
import type { AuditLogCursor, AuditLogRow } from "@business-suite/core";
import { Button, Card, CardHeader, CardTitle, DataTable, EmptyState, SkeletonRows } from "@business-suite/ui";
import { useErrorToast } from "../lib/use-error-toast";
import { QueryView } from "./QueryStates";

const PAGE_SIZE = 100;

/** Entries shown in red: attempts that were refused or failed. */
const WARNING_ACTIONS = new Set(["access.denied", "auth.loginFailed", "auth.locked"]);

function formatWhen(timestamp: number): string {
  return new Date(timestamp).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Settings → Activity log: who did what and when (voids, edits, stock changes, logins,
 * refused attempts…), newest first, 100 at a time. Read-only by design — the log itself is
 * append-only (plans/research/audit-and-backups.md).
 */
export function ActivityLogCard() {
  const { t } = useTranslation(["settings", "common"]);
  const query = useInfiniteQuery({
    queryKey: ["audit-log"],
    queryFn: ({ pageParam }) => window.api.listAuditLog(pageParam),
    initialPageParam: undefined as AuditLogCursor | undefined,
    getNextPageParam: (lastPage: AuditLogRow[]): AuditLogCursor | undefined => {
      const last = lastPage[lastPage.length - 1];
      return lastPage.length === PAGE_SIZE && last ? { createdAt: last.createdAt, id: last.id } : undefined;
    },
  });
  const showError = useErrorToast();

  function loadOlder() {
    void query.fetchNextPage().then((result) => {
      // The rows already shown stay; only the extra page failed.
      if (result.isFetchNextPageError) {
        showError(result.error, t("common:feedback.loadErrorTitle"));
      }
    });
  }

  return (
    <Card className="flex flex-col gap-4">
      <CardHeader>
        <CardTitle>{t("settings:activity.title")}</CardTitle>
      </CardHeader>
      <p className="text-body text-neutral-500">{t("settings:activity.description")}</p>

      <QueryView
        query={query}
        compact
        errorTitle={t("settings:activity.loadError")}
        loading={<SkeletonRows rows={4} columns={3} />}
      >
        {(data) => {
          const rows = data.pages.flat();
          return rows.length === 0 ? (
            <EmptyState
              compact
              icon={History}
              title={t("settings:activity.emptyTitle")}
              description={t("settings:activity.emptyDescription")}
            />
          ) : (
            <>
              <DataTable<AuditLogRow>
                rows={rows}
                getRowId={(r) => r.id}
                columns={[
                  {
                    key: "when",
                    header: t("settings:activity.columns.when"),
                    render: (r) => (
                      <span className="whitespace-nowrap tabular-nums text-neutral-600">{formatWhen(r.createdAt)}</span>
                    ),
                  },
                  {
                    key: "who",
                    header: t("settings:activity.columns.who"),
                    render: (r) => <span className="text-neutral-900">{r.userName ?? t("settings:activity.unknownUser")}</span>,
                  },
                  {
                    key: "what",
                    header: t("settings:activity.columns.what"),
                    render: (r) => (
                      <span className={WARNING_ACTIONS.has(r.action) ? "text-danger-600" : "text-neutral-900"}>{r.summary}</span>
                    ),
                  },
                ]}
              />
              {query.hasNextPage && (
                <Button variant="outline" className="self-center" onClick={loadOlder} isLoading={query.isFetchingNextPage}>
                  {t("settings:activity.loadOlder")}
                </Button>
              )}
            </>
          );
        }}
      </QueryView>
    </Card>
  );
}
