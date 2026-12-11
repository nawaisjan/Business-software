import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../lib/cn";
import { useMediaQuery } from "../lib/use-media-query";
import { Button } from "./Button";

/** Below Tailwind's `sm`: rows become small cards instead of a table that scrolls sideways. */
const PHONE = "(max-width: 639px)";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: "start" | "end";
  /**
   * Where the column goes when rows become cards on a phone (Shopify's list slots):
   * - "title": the row's first line (default: the first column);
   * - "value": top right (default: the last end-aligned column);
   * - "detail": the grey line under the title, value only (default for the rest);
   * - "labelled": the same line, as "Header value";
   * - "hidden": left out on phones.
   * Row actions (key "actions" or no header) sit at the end of the grey line.
   */
  mobile?: "title" | "value" | "detail" | "labelled" | "hidden";
  /** What the card shows instead of `render`, when the phone needs less (null leaves it out). */
  mobileRender?: (row: T) => React.ReactNode;
}

export interface DataTablePagination {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  pagination?: DataTablePagination;
  emptyState?: React.ReactNode;
  className?: string;
  /** When provided, rows become clickable (cursor + hover affordance) — e.g. opening a detail drawer. */
  onRowClick?: (row: T) => void;
  /** Opt a specific row out of the click behavior above (e.g. a row that's read-only/historical). */
  isRowClickable?: (row: T) => boolean;
  /** A totals row under the rows: the label goes in the first column, values under their column keys. */
  totals?: { label: string; values: Partial<Record<string, React.ReactNode>> };
}

/**
 * Renders one already-fetched page of rows. Pagination happens at the query layer
 * (IPC/API), not here — the brief requires lists/reports to paginate from data
 * volumes of 10,000+, which only works if we never load the whole table client-side.
 */
export function DataTable<T>({
  columns,
  rows,
  getRowId,
  pagination,
  emptyState,
  className,
  onRowClick,
  isRowClickable,
  totals,
}: DataTableProps<T>) {
  const phone = useMediaQuery(PHONE);
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }
  if (phone) {
    return (
      <div className={cn("overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5", className)}>
        <CardList
          columns={columns}
          rows={rows}
          getRowId={getRowId}
          onRowClick={onRowClick}
          isRowClickable={isRowClickable}
          totals={totals}
        />
        {pagination && <Pager pagination={pagination} />}
      </div>
    );
  }

  return (
    <div className={cn("overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5", className)}>
      <table className="w-full text-start text-body">
        <thead>
          <tr>
            {columns.map((col) => (
              <th
                key={col.key}
                className={cn(
                  "px-4 py-3 text-caption font-semibold uppercase tracking-wide text-neutral-500",
                  col.align === "end" ? "text-end" : "text-start",
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const clickable = !!onRowClick && (isRowClickable ? isRowClickable(row) : true);
            return (
              <tr
                key={getRowId(row)}
                onClick={clickable ? () => onRowClick!(row) : undefined}
                className={cn(
                  "border-t border-neutral-100 transition-colors first:border-t-0 hover:bg-neutral-50",
                  clickable && "cursor-pointer",
                )}
              >
                {columns.map((col) => (
                  <td key={col.key} className={cn("px-4 py-3 text-neutral-900", col.align === "end" ? "text-end" : "text-start")}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        {totals && (
          <tfoot>
            <tr className="border-t-2 border-neutral-200 bg-neutral-50 font-semibold">
              {columns.map((col, i) => (
                <td key={col.key} className={cn("px-4 py-3 text-neutral-900", col.align === "end" ? "text-end" : "text-start")}>
                  {totals.values[col.key] ?? (i === 0 ? totals.label : null)}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {pagination && <Pager pagination={pagination} />}
    </div>
  );
}

function Pager({ pagination }: { pagination: DataTablePagination }) {
  if (pagination.pageCount <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-neutral-100 px-4 py-3">
      <span className="text-caption text-neutral-500">
        Page {pagination.page} of {pagination.pageCount}
      </span>
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={pagination.page <= 1}
          onClick={() => pagination.onPageChange(pagination.page - 1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={pagination.page >= pagination.pageCount}
          onClick={() => pagination.onPageChange(pagination.page + 1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

type Slots<T> = {
  title?: DataTableColumn<T>;
  values: DataTableColumn<T>[];
  details: DataTableColumn<T>[];
  actions: DataTableColumn<T>[];
};

/** Sorts the columns into the card's places, filling in the defaults described on `mobile`. */
function slotsFor<T>(columns: DataTableColumn<T>[]): Slots<T> {
  const shown = columns.filter((c) => c.mobile !== "hidden");
  const isAction = (c: DataTableColumn<T>) => !c.header || c.key === "actions";
  const actions = shown.filter(isAction);
  const named = shown.filter((c) => !isAction(c));
  const title = named.find((c) => c.mobile === "title") ?? named.find((c) => !c.mobile);
  let values = named.filter((c) => c.mobile === "value");
  if (values.length === 0) {
    const last = [...named].reverse().find((c) => c !== title && !c.mobile && c.align === "end");
    values = last ? [last] : [];
  }
  const details = named.filter((c) => c !== title && !values.includes(c));
  return { title, values, details, actions };
}

const blank = (node: React.ReactNode) => node === null || node === undefined || node === false || node === "";

/** One line of small values separated by dots; "labelled" columns carry their header. */
function DetailLine<T>({ columns, cell }: { columns: DataTableColumn<T>[]; cell: (c: DataTableColumn<T>) => React.ReactNode }) {
  const parts = columns.map((c) => ({ c, node: cell(c) })).filter((p) => !blank(p.node));
  if (parts.length === 0) return null;
  // The dot stays on the end of its line (no-break space), so a wrapped line never starts with one.
  return (
    <div className="min-w-0">
      {parts.map(({ c, node }, i) => (
        <React.Fragment key={c.key}>
          <span className="inline-flex items-center whitespace-nowrap">
            {c.mobile === "labelled" && <span className="me-1">{c.header}</span>}
            <span className={c.mobile === "labelled" ? "text-neutral-700" : undefined}>{node}</span>
            {i < parts.length - 1 && <span aria-hidden="true">{"\u00a0·"}</span>}
          </span>{" "}
        </React.Fragment>
      ))}
    </div>
  );
}

function CardList<T>({
  columns,
  rows,
  getRowId,
  onRowClick,
  isRowClickable,
  totals,
}: Pick<DataTableProps<T>, "columns" | "rows" | "getRowId" | "onRowClick" | "isRowClickable" | "totals">) {
  const { title, values, details, actions } = slotsFor(columns);
  const totalDetails = totals
    ? details.filter((c) => !blank(totals.values[c.key])).map((c) => ({ ...c, mobile: "labelled" as const }))
    : [];
  const valueLine = (cell: (c: DataTableColumn<T>) => React.ReactNode) => values.map((c) => cell(c)).filter((n) => !blank(n));
  return (
    <ul role="list">
      {rows.map((row) => {
        const clickable = !!onRowClick && (isRowClickable ? isRowClickable(row) : true);
        const cell = (c: DataTableColumn<T>) => (c.mobileRender ?? c.render)(row);
        const shownValues = valueLine(cell);
        return (
          <li
            key={getRowId(row)}
            onClick={clickable ? () => onRowClick!(row) : undefined}
            className={cn(
              "flex flex-col gap-1 border-t border-neutral-100 px-4 py-3 text-body first:border-t-0",
              clickable && "cursor-pointer active:bg-neutral-50",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 font-medium text-neutral-900">{title && cell(title)}</div>
              {shownValues.length > 0 && (
                <div className="flex shrink-0 flex-col items-end font-semibold tabular-nums text-neutral-900">
                  {shownValues.map((n, i) => (
                    <span key={i}>{n}</span>
                  ))}
                </div>
              )}
            </div>
            {(details.length > 0 || actions.length > 0) && (
              <div className="flex items-center justify-between gap-3 text-caption text-neutral-500">
                <DetailLine columns={details} cell={cell} />
                {actions.length > 0 && (
                  <div className="-my-1 flex shrink-0 items-center gap-1">
                    {actions.map((c) => (
                      <React.Fragment key={c.key}>{cell(c)}</React.Fragment>
                    ))}
                  </div>
                )}
              </div>
            )}
          </li>
        );
      })}
      {totals && (
        <li className="flex flex-col gap-1 border-t-2 border-neutral-200 bg-neutral-50 px-4 py-3 text-body font-semibold text-neutral-900">
          <div className="flex items-start justify-between gap-3">
            <span>{totals.label}</span>
            <span className="tabular-nums">{values.map((c) => totals.values[c.key]).find((n) => !blank(n))}</span>
          </div>
          {totalDetails.length > 0 && (
            <div className="text-caption font-normal text-neutral-500">
              <DetailLine columns={totalDetails} cell={(c) => totals.values[c.key]} />
            </div>
          )}
        </li>
      )}
    </ul>
  );
}
