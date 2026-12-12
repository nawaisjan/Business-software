import * as React from "react";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { BookOpen, Trash2 } from "lucide-react";
import { Button, DataTable, EmptyState, SkeletonRows, useToast } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { DeleteReasonInput, ListMoneyBookInput, MoneyBookRow } from "@business-suite/core";
import { QueryView } from "../../components/QueryStates";
import { DeleteDialog, ENTRY_DELETE_REASONS } from "../../components/DeleteDialog";
import { useDeletedView } from "../../components/DeletedView";
import { formatDateTimeLabel } from "../../lib/date-range";
import { invalidateBusinessData } from "../../lib/invalidate";
import { ipcErrorMessage } from "../../lib/errors";
import { useErrorToast } from "../../lib/use-error-toast";
import { csvMoney } from "../../lib/csv";
import { downloadTable, type TableFormat } from "../../lib/spreadsheet";
import { ACCOUNT_ICONS } from "./AccountDialogs";
import { MONEY_QUERY_KEYS } from "./MoneyModal";
import { entryReason, useEntrySource } from "./entry-source";

const PAGE_SIZE = 100;
const EXPORT_PAGE = 500;

export type MoneyBookFilters = Omit<ListMoneyBookInput, "offset" | "limit">;

/** One line for a row: "Undone · Sale voided · A-000001 · Ali". */
function what(t: TFunction, r: MoneyBookRow) {
  return [r.reversal ? t("cashBank:statement.undone") : null, entryReason(t, r), r.source?.label, r.note]
    .filter(Boolean)
    .join(" · ");
}

/** The whole period with these filters (not just the rows on screen), as a spreadsheet. */
export async function downloadMoneyBook(t: TFunction, filters: MoneyBookFilters, format: TableFormat) {
  const rows: MoneyBookRow[] = [];
  for (let more = true; more;) {
    const page = await window.api.listMoneyBook({ ...filters, offset: rows.length, limit: EXPORT_PAGE });
    rows.push(...page.rows);
    more = page.more;
  }
  downloadTable(
    "money-book",
    [
      { header: t("common:date"), get: (r: MoneyBookRow) => formatDateTimeLabel(r.date) },
      { header: t("cashBank:book.account"), get: (r: MoneyBookRow) => r.accountName },
      { header: t("cashBank:book.what"), get: (r: MoneyBookRow) => what(t, r) },
      { header: t("cashBank:statement.in"), get: (r: MoneyBookRow) => (r.amountDelta > 0 ? csvMoney(r.amountDelta) : "") },
      { header: t("cashBank:statement.out"), get: (r: MoneyBookRow) => (r.amountDelta < 0 ? csvMoney(-r.amountDelta) : "") },
    ],
    rows,
    format,
  );
}

/**
 * Cash & Bank → Money book (plans/research/cash-bank.md): every money move in the period, newest
 * first, 100 at a time. A row opens what it came from; a Money in / out entry can be voided here.
 */
export function MoneyBookTable({ filters, filtered }: { filters: MoneyBookFilters; filtered: boolean }) {
  const { t } = useTranslation(["cashBank", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const queryClient = useQueryClient();
  const source = useEntrySource();
  const [voiding, setVoiding] = React.useState<MoneyBookRow | null>(null);

  const query = useInfiniteQuery({
    queryKey: ["accounts", "money-book", filters],
    queryFn: ({ pageParam }) => window.api.listMoneyBook({ ...filters, offset: pageParam, limit: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.length * PAGE_SIZE : undefined),
  });
  function loadMore() {
    void query.fetchNextPage().then((result) => {
      // The rows already shown stay; only the extra page failed.
      if (result.isFetchNextPageError) showError(result.error, t("common:feedback.loadErrorTitle"));
    });
  }

  const deletedView = useDeletedView();
  const voidMutation = useMutation({
    mutationFn: ({ row, why }: { row: MoneyBookRow; why: DeleteReasonInput }) =>
      window.api.voidMoneyEntry(row.moneyEntry!.id, why),
    onSuccess: (_v, { row }) => {
      invalidateBusinessData(queryClient);
      for (const queryKey of MONEY_QUERY_KEYS) void queryClient.invalidateQueries({ queryKey });
      toast.success(
        t("cashBank:deleted.done", { amount: formatMoney(Math.abs(row.amountDelta)) }),
        deletedView.canSee
          ? {
              description: t("cashBank:deleted.toastHint"),
              action: { label: t("common:deletedView.open"), onClick: () => deletedView.show(true) },
            }
          : undefined,
      );
      setVoiding(null);
    },
  });
  const canVoid = (r: MoneyBookRow) => !!r.moneyEntry && !r.moneyEntry.voided && !r.reversal;

  return (
    <section className="flex flex-col gap-3" aria-labelledby="money-book-heading">
      <h2 id="money-book-heading" className="text-body font-semibold text-neutral-900">
        {t("cashBank:book.title")}
      </h2>
      <QueryView query={query} loading={<SkeletonRows rows={6} columns={5} />}>
        {(data) => {
          const rows = data.pages.flatMap((p) => p.rows);
          const totals = data.pages[0]!;
          if (rows.length === 0) {
            return (
              <EmptyState
                icon={BookOpen}
                title={t(filtered ? "cashBank:book.noMatchTitle" : "cashBank:book.emptyTitle")}
                description={t(filtered ? "cashBank:book.noMatchDescription" : "cashBank:book.emptyDescription")}
              />
            );
          }
          return (
            <div className="flex flex-col gap-4">
              <DataTable<MoneyBookRow>
                rows={rows}
                getRowId={(r) => r.id}
                onRowClick={(r) => source.open(r.source)}
                isRowClickable={(r) => source.canOpen(r.source)}
                columns={[
                  {
                    key: "date",
                    header: t("common:date"),
                    render: (r) => <span className="whitespace-nowrap">{formatDateTimeLabel(r.date)}</span>,
                  },
                  {
                    key: "account",
                    header: t("cashBank:book.account"),
                    render: (r) => {
                      const Icon = ACCOUNT_ICONS[r.accountType];
                      return (
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <Icon className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
                          {r.accountName}
                        </span>
                      );
                    },
                  },
                  {
                    key: "what",
                    mobile: "title",
                    header: t("cashBank:book.what"),
                    render: (r) => {
                      const struck = r.moneyEntry?.voided && !r.reversal;
                      return (
                        <span className={r.reversal || struck ? "text-neutral-500" : undefined}>
                          {r.reversal && <span className="me-1 font-medium">{t("cashBank:statement.undone")} ·</span>}
                          <span className={struck ? "line-through" : undefined}>{entryReason(t, r)}</span>
                          {(r.source?.label || r.note) && (
                            <span className="block text-caption text-neutral-500">
                              {[r.source?.label, r.note].filter(Boolean).join(" · ")}
                            </span>
                          )}
                        </span>
                      );
                    },
                  },
                  {
                    key: "in",
                    mobile: "value",
                    header: t("cashBank:statement.in"),
                    align: "end",
                    render: (r) =>
                      r.amountDelta > 0 ? (
                        <span className="tabular-nums text-success-700">{formatMoney(r.amountDelta)}</span>
                      ) : (
                        ""
                      ),
                  },
                  {
                    key: "out",
                    mobile: "value",
                    header: t("cashBank:statement.out"),
                    align: "end",
                    render: (r) =>
                      r.amountDelta < 0 ? (
                        <span className="tabular-nums text-danger-600">{formatMoney(-r.amountDelta)}</span>
                      ) : (
                        ""
                      ),
                  },
                  {
                    key: "actions",
                    header: "",
                    align: "end",
                    render: (r) =>
                      canVoid(r) ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setVoiding(r);
                          }}
                          aria-label={t("cashBank:deleted.deleteFor", {
                            what: entryReason(t, r),
                            amount: formatMoney(Math.abs(r.amountDelta)),
                          })}
                          className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-danger-600"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      ) : null,
                  },
                ]}
                totals={{
                  label: t("cashBank:book.total"),
                  values: { in: formatMoney(totals.totalIn), out: formatMoney(totals.totalOut) },
                }}
              />
              {query.hasNextPage && (
                <Button variant="outline" className="self-center" isLoading={query.isFetchingNextPage} onClick={loadMore}>
                  {t("common:list.showMore")}
                </Button>
              )}
            </div>
          );
        }}
      </QueryView>
      {source.drawers}
      <DeleteDialog
        open={!!voiding}
        title={t("cashBank:deleted.deleteTitle", {
          what: voiding ? entryReason(t, voiding) : "",
          amount: formatMoney(Math.abs(voiding?.amountDelta ?? 0)),
        })}
        changes={
          voiding
            ? [
                t(voiding.amountDelta > 0 ? "cashBank:deleted.moneyOut" : "cashBank:deleted.moneyIn", {
                  amount: formatMoney(Math.abs(voiding.amountDelta)),
                  account: voiding.accountName,
                }),
              ]
            : []
        }
        reasons={ENTRY_DELETE_REASONS}
        isLoading={voidMutation.isPending}
        error={voidMutation.error ? ipcErrorMessage(voidMutation.error) : null}
        onConfirm={(why) => voiding && voidMutation.mutate({ row: voiding, why })}
        onClose={() => {
          setVoiding(null);
          voidMutation.reset();
        }}
      />
    </section>
  );
}
