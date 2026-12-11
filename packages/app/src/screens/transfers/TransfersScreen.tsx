import * as React from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeftRight, ListFilter } from "lucide-react";
import { Button, DataTable, EmptyState, SkeletonRows } from "@business-suite/ui";
import type { ListTransfersInput, TransferListRow } from "@business-suite/core";
import { formatDateLabel } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";
import { useErrorToast } from "../../lib/use-error-toast";
import { useBranchCount, useHereBranchId } from "../../lib/use-branch-count";
import { PageHeader } from "../../components/PageHeader";
import { ChoiceFilter, SearchBox } from "../../components/ListToolbar";
import { useItemsTabs } from "../../components/ItemsTabs";
import { QueryView } from "../../components/QueryStates";
import { TransferDrawer, TransferStatus, transferState, usePlaceLabel } from "./transfer-parts";

const PAGE_SIZE = 100;
type View = NonNullable<ListTransfersInput["view"]>;

/**
 * Items → Transfers (plans/research/branches.md, B3): stock sent between places and branches,
 * newest first. A row opens the transfer; `?id=` opens one directly (Home's alert, a toast).
 */
export function TransfersScreen() {
  const { t } = useTranslation(["transfers", "items", "common"]);
  const navigate = useNavigate();
  const tabs = useItemsTabs();
  const canAdjust = useCan("inventory.adjust");
  const showError = useErrorToast();
  const place = usePlaceLabel();
  const multiBranch = useBranchCount() > 1;
  const hereId = useHereBranchId();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = React.useState("");
  const [view, setView] = React.useState<View>(() => (params.get("view") as View) || "all");

  const filters: ListTransfersInput = { view, search: search || undefined, branchId: hereId ?? undefined };
  const query = useInfiniteQuery({
    queryKey: ["items", "transfers", "list", filters],
    queryFn: ({ pageParam }) => window.api.listTransfers({ ...filters, offset: pageParam, limit: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length * PAGE_SIZE : undefined),
  });

  function loadMore() {
    void query.fetchNextPage().then((result) => {
      if (result.isFetchNextPageError) showError(result.error, t("common:feedback.loadErrorTitle"));
    });
  }

  const views: View[] = multiBranch ? ["all", "incoming", "outgoing", "in_transit"] : ["all"];
  const filtered = !!(search || view !== "all");

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("items:title")}
        tabs={tabs}
        search={<SearchBox value={search} placeholder={t("transfers:searchPlaceholder")} onSearch={setSearch} />}
        toolbar={
          <>
            {views.length > 1 && (
              <ChoiceFilter
                label={t("transfers:viewFilter")}
                icon={ListFilter}
                active={view !== "all"}
                value={view}
                onChange={setView}
                options={views.map((v) => ({ value: v, label: t(`transfers:views.${v}`) }))}
              />
            )}
          </>
        }
        actions={
          canAdjust && (
            <Button size="sm" onClick={() => navigate("/items/transfers/new")}>
              {t("transfers:new")}
            </Button>
          )
        }
      />

      <QueryView query={query} loading={<SkeletonRows rows={6} columns={5} />}>
        {(data) => {
          const rows = data.pages.flatMap((p) => p.rows);
          return rows.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title={t(filtered ? "transfers:noMatchTitle" : "transfers:emptyTitle")}
              description={t(filtered ? "transfers:noMatchDescription" : "transfers:emptyDescription")}
            />
          ) : (
            <div className="flex flex-col gap-4">
              <DataTable<TransferListRow>
                rows={rows}
                getRowId={(r) => r.id}
                onRowClick={(r) => setParams({ id: r.id })}
                columns={[
                  {
                    key: "number",
                    header: t("transfers:number"),
                    render: (r) => (
                      <span className="flex flex-col">
                        <span className="font-medium text-neutral-900">{r.number}</span>
                        {r.note && <span className="text-caption text-neutral-500">{r.note}</span>}
                      </span>
                    ),
                  },
                  { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
                  { key: "from", header: t("transfers:from"), render: (r) => place(r.fromName, r.fromBranchName) },
                  { key: "to", header: t("transfers:to"), render: (r) => place(r.toName, r.toBranchName) },
                  {
                    key: "items",
                    header: t("transfers:items"),
                    align: "end",
                    render: (r) => t("transfers:itemsCount", { count: r.items, qty: r.qty }),
                  },
                  {
                    key: "status",
                    header: t("common:list.status"),
                    render: (r) => <TransferStatus state={transferState(r.status, r.partlyReceived)} />,
                  },
                ]}
              />
              {query.hasNextPage && (
                <Button variant="outline" className="self-center" onClick={loadMore} isLoading={query.isFetchingNextPage}>
                  {t("common:list.showMore")}
                </Button>
              )}
            </div>
          );
        }}
      </QueryView>

      <TransferDrawer id={params.get("id")} onClose={() => setParams({})} />
    </div>
  );
}
