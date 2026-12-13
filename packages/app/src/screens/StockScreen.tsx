import * as React from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { History, ListFilter, Trash2, Warehouse } from "lucide-react";
import { Button, DataTable, DropdownMenuItem, EmptyState, SkeletonRows, useToast } from "@business-suite/ui";
import { STOCK_MOVE_KINDS, type StockMoveKind } from "@business-suite/core/client";
import type { DeleteReasonInput, ListStockMovesInput, StockMoveRow } from "@business-suite/core";
import { formatDateLabel, getThisMonthRange, type DateRange } from "../lib/date-range";
import { downloadTable, type TableFormat } from "../lib/spreadsheet";
import { ExportMenu } from "../components/ExportMenu";
import { PageHeader } from "../components/PageHeader";
import { ChoiceFilter, DateRangeButton, SearchBox } from "../components/ListToolbar";
import { StockAdjustModal } from "../components/StockAdjustModal";
import { StockMoveType, StockQty, useStockMoveLabel } from "../components/StockMoveType";
import { useItemsTabs } from "../components/ItemsTabs";
import { QueryView } from "../components/QueryStates";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { RowMenu } from "../components/RowMenu";
import { StockDeleteDialog } from "../components/StockDeleteDialog";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";

const PAGE_SIZE = 100;
const EXPORT_PAGE = 500;
const ALL = "";

/**
 * Items → Stock: the shop's stock book (plans/research/items-and-stock.md). Every stock
 * movement in the period, newest first, 100 at a time; a row opens the item.
 */
export function StockScreen() {
  const { t } = useTranslation(["items", "common"]);
  const navigate = useNavigate();
  const tabs = useItemsTabs();
  const canAdjust = useCan("inventory.adjust");
  const showError = useErrorToast();
  const moveLabel = useStockMoveLabel();
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const [search, setSearch] = React.useState("");
  const [kind, setKind] = React.useState<StockMoveKind | typeof ALL>(ALL);
  const [warehouseId, setWarehouseId] = React.useState(ALL);
  const [adjustOpen, setAdjustOpen] = React.useState(false);
  // "Bring back" from the owner's report: `?again=<deleted stock row>` opens the form filled in.
  const [params, setParams] = useSearchParams();
  const again = params.get("again");
  const closeAdjust = () => {
    setAdjustOpen(false);
    if (!again) return;
    params.delete("again");
    setParams(params, { replace: true });
  };
  const canDelete = useCan("sales.void");
  const queryClient = useQueryClient();
  const toast = useToast();
  const [deleting, setDeleting] = React.useState<StockMoveRow | null>(null);
  const deleteMutation = useMutation({
    mutationFn: ({ row, why }: { row: StockMoveRow; why: DeleteReasonInput }) => window.api.voidStockAdjustment(row.id, why),
    onSuccess: (_, { row }) => {
      invalidateBusinessData(queryClient);
      toast.success(t("items:deleteStock.done", { name: row.itemName }));
      setDeleting(null);
    },
  });

  const { data: warehouses = [] } = useQuery({ queryKey: ["warehouses"], queryFn: () => window.api.listWarehouses() });
  const filters: ListStockMovesInput = {
    start: range.start,
    end: range.end,
    search: search || undefined,
    kind: kind || undefined,
    warehouseId: warehouseId || undefined,
  };
  const query = useInfiniteQuery({
    queryKey: ["items", "stock-moves", filters],
    queryFn: ({ pageParam }) => window.api.listStockMoves({ ...filters, offset: pageParam, limit: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length * PAGE_SIZE : undefined),
  });

  function loadMore() {
    void query.fetchNextPage().then((result) => {
      // The rows already shown stay; only the extra page failed.
      if (result.isFetchNextPageError) showError(result.error, t("common:feedback.loadErrorTitle"));
    });
  }

  /** The whole period, not just the rows loaded so far. */
  async function handleExport(format: TableFormat) {
    try {
      const rows: StockMoveRow[] = [];
      for (let more = true; more;) {
        const page = await window.api.listStockMoves({ ...filters, offset: rows.length, limit: EXPORT_PAGE });
        rows.push(...page.rows);
        more = page.more;
      }
      downloadTable(
        "stock-book",
        [
          { header: t("common:date"), get: (r: StockMoveRow) => formatDateLabel(r.date) },
          { header: t("items:stockBook.item"), get: (r: StockMoveRow) => r.itemName },
          { header: t("items:ledger.type"), get: moveLabel },
          { header: t("items:ledger.qty"), get: (r: StockMoveRow) => r.changeQty },
          { header: t("items:ledger.warehouse"), get: (r: StockMoveRow) => r.warehouseName },
          { header: t("items:stockBook.note"), get: (r: StockMoveRow) => r.note ?? "" },
        ],
        rows,
        format,
      );
    } catch (error) {
      showError(error, t("common:feedback.loadErrorTitle"));
    }
  }

  const kindOptions: { value: StockMoveKind | typeof ALL; label: string }[] = [
    { value: ALL, label: t("items:stockBook.allTypes") },
    ...(Object.keys(STOCK_MOVE_KINDS) as StockMoveKind[]).map((k) => ({ value: k, label: t(`items:stockBook.kinds.${k}`) })),
  ];
  const filtered = !!(search || kind || warehouseId);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("items:title")}
        tabs={tabs}
        search={<SearchBox value={search} placeholder={t("items:stockBook.searchPlaceholder")} onSearch={setSearch} />}
        toolbar={
          <>
            <DateRangeButton range={range} onChange={setRange} />
            <ChoiceFilter
              label={t("items:ledger.type")}
              icon={ListFilter}
              active={!!kind}
              value={kind}
              onChange={setKind}
              options={kindOptions}
            />
            {warehouses.length > 1 && (
              <ChoiceFilter
                label={t("items:ledger.warehouse")}
                icon={Warehouse}
                active={!!warehouseId}
                value={warehouseId}
                onChange={setWarehouseId}
                options={[
                  { value: ALL, label: t("items:stockBook.allWarehouses") },
                  ...warehouses.map((w) => ({ value: w.id, label: w.name })),
                ]}
              />
            )}
          </>
        }
        actions={
          <>
            <ExportMenu onExport={(format) => void handleExport(format)} disabled={!query.data?.pages[0]?.rows.length} />
            {canAdjust && (
              <Button size="sm" onClick={() => setAdjustOpen(true)}>
                {t("items:stockInOut")}
              </Button>
            )}
          </>
        }
      />

      <QueryView query={query} loading={<SkeletonRows rows={6} columns={5} />}>
        {(data) => {
          const rows = data.pages.flatMap((p) => p.rows);
          return rows.length === 0 ? (
            <EmptyState
              icon={History}
              title={t(filtered ? "items:stockBook.noMatchTitle" : "items:stockBook.emptyTitle")}
              description={t(filtered ? "items:stockBook.noMatchDescription" : "items:ledger.emptyDescription")}
            />
          ) : (
            <div className="flex flex-col gap-4">
              <DataTable<StockMoveRow>
                rows={rows}
                getRowId={(r) => r.id}
                onRowClick={(r) => navigate(`/items/${r.itemId}`)}
                columns={[
                  { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
                  {
                    key: "item",
                    header: t("items:stockBook.item"),
                    render: (r) => <span className="font-medium text-neutral-900">{r.itemName}</span>,
                  },
                  { key: "type", header: t("items:ledger.type"), render: (r) => <StockMoveType row={r} /> },
                  { key: "warehouse", header: t("items:ledger.warehouse"), render: (r) => r.warehouseName },
                  { key: "qty", header: t("items:ledger.qty"), align: "end", render: (r) => <StockQty qty={r.changeQty} /> },
                  ...(canDelete
                    ? [
                        {
                          key: "menu",
                          header: "",
                          align: "end" as const,
                          render: (r: StockMoveRow) =>
                            r.deletable && (
                              <RowMenu name={r.itemName}>
                                <DropdownMenuItem onSelect={() => setDeleting(r)} className="text-danger-600">
                                  <Trash2 className="h-4 w-4 text-danger-400" aria-hidden="true" />
                                  {t("common:delete")}
                                </DropdownMenuItem>
                              </RowMenu>
                            ),
                        },
                      ]
                    : []),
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

      <StockAdjustModal open={adjustOpen || !!again} remakeFromId={again} onClose={closeAdjust} />
      <StockDeleteDialog
        row={deleting}
        onClose={() => {
          setDeleting(null);
          deleteMutation.reset();
        }}
        onConfirm={(why) => deleting && deleteMutation.mutate({ row: deleting, why })}
        isLoading={deleteMutation.isPending}
        error={deleteMutation.error ? ipcErrorMessage(deleteMutation.error) : null}
      />
    </div>
  );
}
