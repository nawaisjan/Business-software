import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { History, Trash2, Undo2 } from "lucide-react";
import { formatMoney } from "@business-suite/types";
import type {
  BooksLinesQuery,
  DeleteReasonInput,
  MovementGroup,
  Period,
  MovementRow,
  PartySide,
  StockMovementRow,
  TransactionRow,
  VoidOrReturnRow,
} from "@business-suite/core";
import { DataTable, DropdownMenuItem, EmptyState, useToast, type DataTableColumn } from "@business-suite/ui";
import { ReportShell } from "../../../components/ReportShell";
import { downloadTable, type TableFormat } from "../../../lib/spreadsheet";
import { ExportMenu } from "../../../components/ExportMenu";
import { PrintBills, PrintBillsButton, useDocumentSelection } from "../../../components/DocumentSelection";
import { loadSaleBill, type Bill } from "../../../lib/bill";
import { loadReturnBill } from "../../returns/RefundPanel";
import { useCan } from "../../../lib/use-can";
import { csvMoney } from "../../../lib/csv";
import { formatDateLabel } from "../../../lib/date-range";
import { useDeleteReasonText } from "../../../components/DeleteDialog";
import { RowMenu } from "../../../components/RowMenu";
import { ReturnDeleteDialog, type ReturnToDelete } from "../../returns/ReturnDeleteDialog";
import { ipcErrorMessage } from "../../../lib/errors";
import { invalidateBusinessData } from "../../../lib/invalidate";
import { BooksLinesDrawer, PeriodControls, entryKindLabel, money, toPeriod, type StatementBlock } from "./BooksReportParts";
import { ColumnsReport, usePeriodChoice } from "./ColumnsReport";

/* Breakdowns from the books (plans/research/accounting.md, step 6b). */

/** Expenses or other income by category: Money you made's section, on its own with every comparison. */
export function CategoryScreen({ which }: { which: "expenses" | "otherIncome" }) {
  const { t } = useTranslation("moreReports");
  return (
    <ColumnsReport
      title={t(`${which}.title`)}
      exportName={which === "expenses" ? "expenses-by-category" : "other-income-by-category"}
      queryKey={`books-${which}`}
      fetch={(periods) => window.api.getProfitAndLoss(periods)}
      blocks={(pl): StatementBlock[] => {
        const section = which === "expenses" ? pl.costs : pl.otherIncome;
        return [
          {
            kind: "section",
            key: which,
            title: t(`${which}.section`),
            sign: "",
            goodWhenUp: which === "otherIncome",
            ...section,
          },
        ];
      }}
      drillSign={which === "expenses" ? 1 : -1}
    />
  );
}

/** Sales by customer or purchases by supplier, after voids and returns, without tax. */
export function PartyTotalsScreen({ side }: { side: PartySide }) {
  const { t } = useTranslation("moreReports");
  const key = side === "customers" ? "customers" : "suppliers";
  return (
    <ColumnsReport
      title={t(`${key}.title`)}
      exportName={side === "customers" ? "sales-by-customer" : "purchases-by-supplier"}
      queryKey={`books-party-${side}`}
      fetch={(periods) => window.api.getPartyTotals(side, periods)}
      blocks={(rows): StatementBlock[] => [
        {
          kind: "section",
          key,
          title: t(`${key}.section`),
          hint: t(`${key}.hint`),
          sign: "",
          rows: rows.map((r) => ({
            key: r.partyId ?? "none",
            name: r.name ?? t(side === "customers" ? "customers.walkIn" : "suppliers.noSupplier"),
            amounts: r.amounts,
          })),
          totals: rows.reduce((sum, r) => sum.map((v, i) => v + r.amounts[i]!), rows[0]?.amounts.map(() => 0) ?? [0]),
        },
      ]}
    />
  );
}

/** Discounts given on bills and at settling, and received from suppliers. */
export function DiscountsScreen() {
  const { t } = useTranslation("moreReports");
  return (
    <ColumnsReport
      title={t("discounts.title")}
      exportName="discounts"
      queryKey="books-discounts"
      fetch={(periods) => window.api.getDiscounts(periods)}
      blocks={(d): StatementBlock[] => [
        {
          kind: "section",
          key: "given",
          title: t("discounts.given"),
          sign: "",
          goodWhenUp: false,
          rows: [
            {
              key: "onBills",
              name: t("discounts.onBills"),
              amounts: d.onBills,
            },
            {
              key: "onSettling",
              name: t("discounts.onSettling"),
              amounts: d.onSettling,
            },
          ],
          totals: d.onBills.map((v, i) => v + d.onSettling[i]!),
        },
        {
          kind: "result",
          key: "fromSuppliers",
          title: t("discounts.fromSuppliers"),
          amounts: d.fromSuppliers,
        },
      ]}
    />
  );
}

type ListColumn<T> = DataTableColumn<T> & { csv: (row: T) => unknown };

/** One period's report as a table: the shell, the period picker (no columns), a table and its export. */
function ListReport<T>({
  title,
  exportName,
  queryKey,
  fetch,
  columns,
  rowId,
  note,
  bulk,
  rowMenu,
}: {
  title: string;
  exportName: string;
  queryKey: string;
  fetch: (period: Period) => Promise<{ rows: T[]; more?: boolean; note?: string }>;
  /** The table's columns (with their Excel value) for the period shown. */
  columns: (period: Period) => ListColumn<T>[];
  rowId: (row: T) => string;
  note?: string;
  /** Tick rows → print their bills (one per page) or export just those rows; `printable` = rows with a bill. */
  bulk?: { amountOf: (row: T) => number; load: (row: T) => Promise<Bill>; fileName: string; printable?: (row: T) => boolean };
  /** A row's "⋯" menu items (not exported); null = no menu on that row. */
  rowMenu?: (row: T) => { name: string; items: React.ReactNode } | null;
}) {
  const { t } = useTranslation("moreReports");
  const [period, setPeriod] = usePeriodChoice();
  const range = toPeriod(period.range);
  const query = useQuery({
    queryKey: [queryKey, range],
    queryFn: () => fetch(range),
  });
  const cols = columns(range);
  const exportRows = (rows: T[], format: TableFormat) =>
    downloadTable(
      exportName,
      cols.map((c) => ({ header: c.header, get: c.csv })),
      rows,
      format,
    );
  const [printing, setPrinting] = React.useState<T[] | null>(null);
  const selection = useDocumentSelection({
    rows: query.data?.rows ?? [],
    getId: rowId,
    amountOf: bulk?.amountOf ?? (() => 0),
    actions: (ticked) => {
      const bills = bulk?.printable ? ticked.filter(bulk.printable) : ticked;
      return (
        <>
          {bills.length > 0 && <PrintBillsButton count={bills.length} onPrint={() => setPrinting(bills)} />}
          <ExportMenu onExport={(format) => exportRows(ticked, format)} />
        </>
      );
    },
  });
  if (bulk && printing) {
    const byId = new Map(printing.map((r) => [rowId(r), r]));
    return (
      <PrintBills
        ids={[...byId.keys()]}
        load={(id) => bulk.load(byId.get(id)!)}
        fileName={bulk.fileName}
        onDone={() => setPrinting(null)}
        backLabel={title}
      />
    );
  }
  return (
    <ReportShell
      title={title}
      query={query}
      skeleton={{ cards: 0, columns: cols.length }}
      filters={<PeriodControls value={period} onChange={setPeriod} columns={false} />}
      onExport={(format) => query.data && exportRows(query.data.rows, format)}
    >
      {query.data && (
        <div className="flex flex-col gap-3">
          {(query.data.note ?? note) && <p className="text-caption text-neutral-600">{query.data.note ?? note}</p>}
          <DataTable<T>
            rows={query.data.rows}
            getRowId={rowId}
            selection={bulk ? selection : undefined}
            columns={
              rowMenu
                ? [
                    ...cols,
                    {
                      key: "menu",
                      header: "",
                      align: "end",
                      render: (r) => {
                        const menu = rowMenu(r);
                        return menu && <RowMenu name={menu.name}>{menu.items}</RowMenu>;
                      },
                    },
                  ]
                : cols
            }
            emptyState={<EmptyState icon={History} title={t("empty.title")} description={t("empty.description")} />}
          />
        </div>
      )}
    </ReportShell>
  );
}

/** Every entry in the books for the period: bills, payments, money in and out, stock changes, undos. */
export function AllTransactionsScreen() {
  const { t } = useTranslation(["moreReports", "books", "cashBank"]);
  const what = (r: TransactionRow) => entryKindLabel(t, r);
  return (
    <ListReport<TransactionRow>
      title={t("transactions.title")}
      exportName="all-transactions"
      queryKey="books-all-transactions"
      fetch={async (p) => {
        const { rows, more } = await window.api.getAllTransactions(p);
        return {
          rows,
          note: more ? t("transactions.more", { count: rows.length }) : undefined,
        };
      }}
      rowId={(r) => r.entryId}
      columns={() => [
        {
          key: "date",
          header: t("transactions.date"),
          render: (r) => formatDateLabel(r.date),
          csv: (r) => formatDateLabel(r.date),
        },
        {
          key: "what",
          header: t("transactions.what"),
          render: (r) => (
            <span>
              {what(r)}
              {r.reversal && (
                <span className="ms-2 rounded bg-neutral-100 px-1.5 py-0.5 text-caption text-neutral-700">
                  {t("transactions.undone")}
                </span>
              )}
              {r.memo && <span className="block text-caption text-neutral-500">{r.memo}</span>}
            </span>
          ),
          csv: (r) => [what(r), r.reversal ? t("transactions.undone") : null, r.memo].filter(Boolean).join(" · "),
        },
        {
          key: "number",
          header: t("transactions.number"),
          render: (r) => r.number ?? "—",
          csv: (r) => r.number ?? "",
        },
        {
          key: "party",
          header: t("transactions.party"),
          render: (r) => <span dir="auto">{r.partyName ?? "—"}</span>,
          csv: (r) => r.partyName ?? "",
        },
        {
          key: "amount",
          header: t("transactions.amount"),
          align: "end",
          render: (r) => money(r.amount),
          csv: (r) => csvMoney(r.amount),
        },
      ]}
    />
  );
}

/**
 * Deleted and returned (plans/research/bills.md "Deleted bills"): every bill or entry deleted in the
 * period with who and why, and every return. The owner's one place to check deletes.
 */
export function VoidsAndReturnsScreen() {
  const { t } = useTranslation(["moreReports", "cashBank", "returns", "common"]);
  const reasonText = useDeleteReasonText();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const canDelete = useCan("sales.void");
  const [deleting, setDeleting] = React.useState<ReturnToDelete | null>(null);
  const deleteMutation = useMutation({
    mutationFn: ({ target, why }: { target: ReturnToDelete; why: DeleteReasonInput }) =>
      window.api.voidReturn(target.kind, target.id, why),
    onSuccess: (_, { target }) => {
      invalidateBusinessData(queryClient);
      toast.success(t("returns:deleteReturn.done", { amount: formatMoney(target.amount) }));
      setDeleting(null);
    },
  });
  // A deleted return is made again on the return screen for the same bill: the items are picked again.
  const bringBack = (r: VoidOrReturnRow) => {
    if (r.kind === "stockAdjustment") return navigate(`/items/stock?again=${r.id}`);
    const sale = r.kind === "saleReturnDeleted";
    const params = new URLSearchParams(r.billId ? { [sale ? "sale" : "purchase"]: r.billId } : { mode: "no-bill" });
    params.set("again", r.id);
    navigate(`${sale ? "/returns" : "/purchase-returns"}?${params}`);
  };
  const rowMenu = (r: VoidOrReturnRow) => {
    if (canDelete && (r.kind === "saleReturn" || r.kind === "purchaseReturn"))
      return {
        name: r.number,
        items: (
          <DropdownMenuItem
            onSelect={() =>
              setDeleting({
                kind: r.kind === "saleReturn" ? "sale" : "purchase",
                id: r.id,
                amount: r.amount ?? 0,
                partyName: r.partyName,
              })
            }
            className="text-danger-600"
          >
            <Trash2 className="h-4 w-4 text-danger-400" aria-hidden="true" />
            {t("common:delete")}
          </DropdownMenuItem>
        ),
      };
    if ((r.kind === "saleReturnDeleted" || r.kind === "purchaseReturnDeleted" || r.kind === "stockAdjustment") && !r.remade)
      return {
        name: r.number,
        items: (
          <DropdownMenuItem onSelect={() => bringBack(r)}>
            <Undo2 className="h-4 w-4 text-neutral-400" aria-hidden="true" />
            {t("common:deletedView.bringBack")}
          </DropdownMenuItem>
        ),
      };
    return null;
  };
  const what = (r: VoidOrReturnRow) =>
    [t(`voids.kinds.${r.kind}`), r.kind === "money" ? t(`cashBank:money.kinds.${r.detail}`) : r.detail]
      .filter(Boolean)
      .join(" · ");
  const why = (r: VoidOrReturnRow) => (r.why ? reasonText(r.why.reason, r.why.note) : (r.reason ?? "—"));
  // Printing opens each bill or note, which needs what opening one needs.
  const canPrint = [useCan("parties.view"), useCan("sales.return"), useCan("purchases.create")].every(Boolean);
  return (
    <>
      <ListReport<VoidOrReturnRow>
        title={t("voids.title")}
        exportName="voids-and-returns"
        queryKey="books-voids-returns"
        fetch={async (p) => ({ rows: await window.api.getVoidsAndReturns(p) })}
        rowId={(r) => `${r.kind}:${r.id}`}
        bulk={
          canPrint
            ? {
                amountOf: (r) => r.amount ?? 0,
                printable: (r) => r.kind === "void" || r.kind === "saleReturn" || r.kind === "purchaseReturn",
                // A deleted sale prints the cancelled bill (marked voided); a return its credit or debit note.
                load: (r) =>
                  r.kind === "void"
                    ? loadSaleBill(r.id, { duplicate: true })
                    : loadReturnBill(r.kind === "saleReturn" ? "sale" : "purchase", r.id),
                fileName: "Voids-and-returns.pdf",
              }
            : undefined
        }
        columns={() => [
          {
            key: "date",
            header: t("voids.date"),
            render: (r) => formatDateLabel(r.date),
            csv: (r) => formatDateLabel(r.date),
          },
          {
            key: "kind",
            header: t("voids.kind"),
            render: what,
            csv: what,
          },
          {
            key: "number",
            header: t("voids.number"),
            render: (r) => r.number || "—",
            csv: (r) => r.number,
          },
          {
            key: "against",
            header: t("voids.against"),
            render: (r) => r.against ?? "—",
            csv: (r) => r.against ?? "",
          },
          {
            key: "party",
            header: t("voids.party"),
            render: (r) => (r.partyName ? <span dir="auto">{r.partyName}</span> : "—"),
            csv: (r) => r.partyName ?? "",
          },
          {
            key: "by",
            header: t("voids.by"),
            render: (r) => r.byName ?? "—",
            csv: (r) => r.byName ?? "",
          },
          {
            key: "reason",
            header: t("voids.reason"),
            render: (r) => <span dir="auto">{why(r)}</span>,
            csv: why,
          },
          {
            key: "amount",
            header: t("voids.amount"),
            align: "end",
            render: (r) => (r.amount === null ? "—" : money(r.amount)),
            csv: (r) => (r.amount === null ? "" : csvMoney(r.amount)),
          },
        ]}
        rowMenu={rowMenu}
      />
      <ReturnDeleteDialog
        target={deleting}
        onClose={() => {
          setDeleting(null);
          deleteMutation.reset();
        }}
        onConfirm={(why) => deleting && deleteMutation.mutate({ target: deleting, why })}
        isLoading={deleteMutation.isPending}
        error={deleteMutation.error ? ipcErrorMessage(deleteMutation.error) : null}
      />
    </>
  );
}

/** Each item's stock at the start, in, out and at the end, in quantity and value. */
export function StockMovementScreen() {
  const { t } = useTranslation("moreReports");
  const qty = (key: "openingQty" | "inQty" | "outQty" | "closingQty"): ListColumn<StockMovementRow> => ({
    key,
    header: t(`stock.${key}`),
    align: "end",
    render: (r) => <span className="tabular-nums">{r[key]}</span>,
    csv: (r) => r[key],
  });
  const value = (key: "openingValue" | "inValue" | "outValue" | "closingValue"): ListColumn<StockMovementRow> => ({
    key,
    header: t(`stock.${key}`),
    align: "end",
    render: (r) => money(r[key]),
    csv: (r) => csvMoney(r[key]),
  });
  return (
    <ListReport<StockMovementRow>
      title={t("stock.title")}
      exportName="stock-movement"
      queryKey="books-stock-movement"
      fetch={async (p) => {
        const rows = await window.api.getStockMovement(p);
        const total = rows.reduce((s, r) => s + r.closingValue, 0);
        return {
          rows,
          note: rows.length ? `${t("total")}: ${formatMoney(total)}` : undefined,
        };
      }}
      rowId={(r) => r.itemId}
      columns={() => [
        {
          key: "item",
          header: t("stock.item"),
          render: (r) => <span dir="auto">{r.name}</span>,
          csv: (r) => r.name,
        },
        qty("openingQty"),
        qty("inQty"),
        qty("outQty"),
        qty("closingQty"),
        value("openingValue"),
        value("inValue"),
        value("outValue"),
        value("closingValue"),
      ]}
    />
  );
}

/** Loan statement or owner's money: start, in, out and end per account; tap a name for its entries. */
export function MovementsScreen({ group }: { group: MovementGroup }) {
  const { t } = useTranslation("moreReports");
  const k = group === "loans" ? "loans" : "owner";
  const [drill, setDrill] = React.useState<{
    title: string;
    query: BooksLinesQuery;
  } | null>(null);
  const columns = (range: Period): ListColumn<MovementRow>[] => [
    {
      key: "name",
      header: t(`${k}.name`),
      render: (r) => (
        <button
          type="button"
          className="text-start text-accent-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          onClick={() =>
            setDrill({
              title: r.name,
              query: { ledgerAccountIds: [r.ledgerAccountId], ...range },
            })
          }
        >
          {r.name}
        </button>
      ),
      csv: (r) => r.name,
    },
    ...(["opening", "increase", "decrease", "closing"] as const).map((c) => ({
      key: c,
      header: t(`${k}.${c}`),
      align: "end" as const,
      render: (r: MovementRow) => money(r[c]),
      csv: (r: MovementRow) => csvMoney(r[c]),
    })),
    ...(group === "loans"
      ? [
          {
            key: "interest",
            header: t("loans.interest"),
            align: "end" as const,
            render: (r: MovementRow) => money(r.interest ?? 0),
            csv: (r: MovementRow) => csvMoney(r.interest ?? 0),
          },
        ]
      : []),
  ];
  return (
    <>
      <ListReport<MovementRow>
        title={t(`${k}.title`)}
        exportName={group === "loans" ? "loan-statement" : "owners-money"}
        queryKey={`books-movements-${group}`}
        fetch={async (p) => ({
          rows: await window.api.getAccountMovements(group, p),
        })}
        rowId={(r) => r.ledgerAccountId}
        columns={columns}
        note={group === "owner" ? t("owner.note") : undefined}
      />
      {/* Credit balances: a loan's or the owner's lines read the other way round. */}
      <BooksLinesDrawer
        open={!!drill}
        title={drill?.title ?? ""}
        query={drill?.query ?? null}
        sign={-1}
        onClose={() => setDrill(null)}
      />
    </>
  );
}
