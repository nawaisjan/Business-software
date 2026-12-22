import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Printer } from "lucide-react";
import { Button, Skeleton, useToast, type DataTableSelection } from "@business-suite/ui";
import { formatMoney, now } from "@business-suite/types";
import type { Bill } from "../lib/bill";
import { DocumentShell } from "./DocumentShell";
import { InvoiceView } from "./InvoiceView";
import { QueryView } from "./QueryStates";
import { useReportBack } from "../lib/page-bar";
import { DocumentHeader } from "./DocumentHeader";
import { csvMoney } from "../lib/csv";
import { formatDateLabel } from "../lib/date-range";
import { downloadTable, type TableFormat } from "../lib/spreadsheet";

/** More bills than this at once is a slow print run nobody means to start. */
const MAX_PRINT_BILLS = 100;

/** "Print 3 bills" in a selection bar; past the limit it says so instead. */
export function PrintBillsButton({ count, onPrint }: { count: number; onPrint: () => void }) {
  const { t } = useTranslation("common");
  const toast = useToast();
  return (
    <Button
      size="sm"
      disabled={count === 0}
      onClick={() => (count > MAX_PRINT_BILLS ? toast.error(t("list.printTooMany", { max: MAX_PRINT_BILLS })) : onPrint())}
    >
      <Printer className="h-4 w-4" aria-hidden="true" />
      {t("list.printBills", { count })}
    </Button>
  );
}

/**
 * Ticking on a list of documents (sales, purchases, expenses): the bar reads "3 selected · Rs X"
 * with the actions for the ticked rows. Ticks of rows no longer shown (a filter changed) are ignored.
 */
export function useDocumentSelection<T>({
  rows,
  getId,
  amountOf,
  actions,
}: {
  rows: T[];
  getId: (row: T) => string;
  amountOf: (row: T) => number;
  actions: (ticked: T[]) => React.ReactNode;
}): DataTableSelection & { clear: () => void } {
  const { t } = useTranslation("common");
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const ticked = rows.filter((r) => selected.has(getId(r)));
  return {
    selected,
    onChange: setSelected,
    clear: () => setSelected(new Set()),
    bar: (
      <>
        <span className="font-medium">
          {t("list.selected", { count: ticked.length, amount: formatMoney(ticked.reduce((s, r) => s + amountOf(r), 0)) })}
        </span>
        <span className="ms-auto flex flex-wrap gap-2">{actions(ticked)}</span>
      </>
    ),
    selectPageLabel: t("list.selectAll"),
    selectRowLabel: t("list.selectRow"),
    clearLabel: t("list.clearSelection"),
  };
}

/** Several bills in one print run or PDF, one bill per page. The caller's back arrow leaves it (also on a load error). */
export function PrintBills({
  ids,
  load,
  fileName,
  onDone,
  backLabel,
}: {
  ids: string[];
  load: (id: string) => Promise<Bill>;
  fileName: string;
  onDone: () => void;
  /** The top bar's back arrow to the list, unless the page sets its own. */
  backLabel?: string;
}) {
  const { t } = useTranslation("common");
  useReportBack(backLabel ? { label: backLabel, onClick: onDone } : undefined);
  const query = useQuery({
    queryKey: ["print-bills", fileName, ids],
    queryFn: () => Promise.all(ids.map(load)),
    gcTime: 0,
  });
  return (
    <QueryView
      query={query}
      errorTitle={t("list.billsFailed")}
      loading={<Skeleton className="mx-auto h-[40rem] w-full max-w-2xl" />}
    >
      {(bills) => (
        <DocumentShell fileName={fileName} onDone={onDone} printLabel={t("list.printBills", { count: bills.length })}>
          {bills.map((bill, i) => (
            <div
              key={ids[i]}
              className="border-b border-neutral-200 last:border-0 print:border-0 [&:not(:last-child)]:break-after-page"
            >
              <InvoiceView bill={bill} />
            </div>
          ))}
        </DocumentShell>
      )}
    </QueryView>
  );
}

/** A column of a document list, shared by its export and its printed list. Money is in paisa. */
export interface ListColumn<T> {
  header: string;
  get: (row: T) => string | number;
  money?: boolean;
}

/** The rows to Excel/CSV: money as plain rupees so Excel can sum it. */
export function exportList<T>(name: string, columns: ListColumn<T>[], rows: T[], format: TableFormat) {
  downloadTable(
    name,
    columns.map((c) => ({ header: c.header, get: (r: T) => (c.money ? csvMoney(c.get(r) as number) : c.get(r)) })),
    rows,
    format,
  );
}

/** The ticked rows as a printed A4 list under the shop's name, with their total. */
export function PrintList<T>({
  title,
  columns,
  rows,
  getId,
  total,
  onDone,
  backLabel,
}: {
  title: string;
  columns: ListColumn<T>[];
  rows: T[];
  getId: (row: T) => string;
  /** Paisa, printed under the last column. */
  total: number;
  onDone: () => void;
  backLabel: string;
}) {
  const { t } = useTranslation("common");
  useReportBack({ label: backLabel, onClick: onDone });
  const today = formatDateLabel(now());
  const cell = (c: ListColumn<T>, r: T) => (c.money ? formatMoney(c.get(r) as number) : c.get(r));
  return (
    <DocumentShell fileName={`${title}-${today}.pdf`.replace(/[^\p{L}\p{N}.]+/gu, "-")} onDone={onDone}>
      <div className="flex flex-col gap-6 p-10 text-body text-neutral-900">
        <style>{"@page { size: A4; margin: 14mm; }"}</style>
        <DocumentHeader>
          <p className="text-body font-semibold text-neutral-900">{title}</p>
          <p className="text-caption text-neutral-500">{t("list.printedOn", { date: today, count: rows.length })}</p>
        </DocumentHeader>
        <table className="w-full text-body">
          <thead className="[display:table-header-group]">
            <tr className="border-b border-neutral-300 text-caption text-neutral-500">
              {columns.map((c) => (
                <th key={c.header} className={c.money ? "py-2 text-end" : "py-2 pe-3 text-start"}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={getId(r)} className="border-b border-neutral-200 [break-inside:avoid]">
                {columns.map((c) => (
                  <td key={c.header} dir="auto" className={c.money ? "py-2 text-end tabular-nums" : "py-2 pe-3"}>
                    {cell(c, r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="py-3" colSpan={columns.length - 1}>
                {t("total")}
              </td>
              <td className="py-3 text-end tabular-nums">{formatMoney(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </DocumentShell>
  );
}
