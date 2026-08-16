import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../lib/cn";
import { Button } from "./Button";

export interface DataTableColumn<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  align?: "start" | "end";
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
}: DataTableProps<T>) {
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }

  return (
    <div className={cn("overflow-x-auto rounded-lg border border-neutral-200 bg-white shadow-sm", className)}>
      <table className="w-full text-start text-body">
        <thead className="border-b border-neutral-200 bg-neutral-50">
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
                  "border-b border-neutral-100 transition-colors last:border-0 hover:bg-neutral-50",
                  clickable && "cursor-pointer",
                )}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={cn("px-4 py-3 text-neutral-900", col.align === "end" ? "text-end" : "text-start")}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {pagination && pagination.pageCount > 1 && (
        <div className="flex items-center justify-between border-t border-neutral-200 px-4 py-3">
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
      )}
    </div>
  );
}
