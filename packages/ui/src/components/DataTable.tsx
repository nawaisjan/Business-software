import * as React from "react";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, X } from "lucide-react";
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
  /** The header sorts by this column (needs `sort` on the table). */
  sortable?: boolean;
}

export interface DataTablePagination {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** The footer's words, e.g. "Showing 1–50 of 457" (shown even when there's one page). */
  summary?: React.ReactNode;
  /** A rows-per-page picker, next to the page buttons. */
  pageSize?: React.ReactNode;
  /** Accessible names for the page buttons. */
  previousLabel?: string;
  nextLabel?: string;
}

/**
 * Ticking rows for bulk actions (plans/research/items-and-stock.md, "row selection"): a tick box per
 * row and in the header (this page), Shift-click ticks a range, Esc clears. While rows are ticked the
 * header becomes `bar` (the count and the actions). Phones: press and hold a card to start ticking.
 */
export interface DataTableSelection {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** Shown in place of the header while something is ticked: "3 selected", the actions. */
  bar: React.ReactNode;
  /** Accessible names: the header tick box, a row's tick box, the clear button. */
  selectPageLabel: string;
  selectRowLabel: string;
  clearLabel: string;
}

export interface DataTableSort {
  key: string;
  direction: "asc" | "desc";
  onChange: (key: string, direction: "asc" | "desc") => void;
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
  selection?: DataTableSelection;
  sort?: DataTableSort;
  /** The header stays in view while the page scrolls (long lists). The table then can't scroll sideways. */
  stickyHeader?: boolean;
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
  selection,
  sort,
  stickyHeader,
}: DataTableProps<T>) {
  const phone = useMediaQuery(PHONE);
  const tick = useTicking(rows, getRowId, selection);
  if (rows.length === 0 && emptyState) {
    return <>{emptyState}</>;
  }
  if (phone) {
    return (
      <div className={cn("overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5", className)}>
        {selection && selection.selected.size > 0 && <SelectionBar selection={selection} tick={tick} />}
        <CardList
          columns={columns}
          rows={rows}
          getRowId={getRowId}
          onRowClick={onRowClick}
          isRowClickable={isRowClickable}
          totals={totals}
          selection={selection}
          tick={tick}
        />
        {pagination && <Pager pagination={pagination} />}
      </div>
    );
  }

  const headCell = "px-4 py-3 text-caption font-semibold uppercase tracking-wide text-neutral-500";
  const ticking = !!selection && selection.selected.size > 0;
  return (
    <div
      className={cn(
        "rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5",
        stickyHeader ? "overflow-x-clip" : "overflow-x-auto",
        className,
      )}
    >
      <table className="w-full text-start text-body">
        {/* While rows are ticked the bar covers the header row instead of replacing it, so the columns never jump. */}
        <thead
          className={cn(
            selection && "relative",
            stickyHeader && "sticky top-0 z-10 bg-white shadow-[inset_0_-1px_0_theme(colors.neutral.200)]",
          )}
        >
          <tr>
            {selection && (
              <th className="w-10 py-3 pe-0 ps-4">
                <TickBox state={tick.pageState} label={selection.selectPageLabel} onChange={tick.togglePage} />
                {ticking && (
                  <div className="absolute inset-0 z-10 flex flex-col justify-center bg-white text-start font-normal normal-case">
                    <SelectionBar selection={selection} tick={tick} />
                  </div>
                )}
              </th>
            )}
            {columns.map((col) => (
              <th
                key={col.key}
                aria-sort={sort?.key === col.key ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
                className={cn(headCell, col.align === "end" ? "text-end" : "text-start")}
              >
                {sort && col.sortable ? <SortButton col={col} sort={sort} /> : col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const id = getRowId(row);
            const clickable = !!onRowClick && (isRowClickable ? isRowClickable(row) : true);
            const ticked = !!selection?.selected.has(id);
            const focusable = clickable || !!selection;
            return (
              <tr
                key={id}
                tabIndex={focusable ? 0 : undefined}
                aria-selected={selection ? ticked : undefined}
                onClick={clickable ? () => onRowClick!(row) : undefined}
                onKeyDown={
                  focusable
                    ? (e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" && clickable) onRowClick!(row);
                        else if (e.key === " " && selection) {
                          e.preventDefault();
                          tick.toggle(index, e.shiftKey);
                        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                          e.preventDefault();
                          const next =
                            e.key === "ArrowDown" ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
                          (next as HTMLElement | null)?.focus();
                        }
                      }
                    : undefined
                }
                className={cn(
                  "border-t border-neutral-100 transition-colors first:border-t-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500",
                  ticked ? "bg-accent-50/60 hover:bg-accent-50" : "hover:bg-neutral-50",
                  clickable && "cursor-pointer",
                )}
              >
                {selection && (
                  <td className="w-10 py-3 pe-0 ps-4" onClick={(e) => e.stopPropagation()}>
                    <TickBox
                      state={ticked ? "on" : "off"}
                      label={selection.selectRowLabel}
                      onChange={(shift) => tick.toggle(index, shift)}
                    />
                  </td>
                )}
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
              {selection && <td />}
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

export type TickState = "on" | "off" | "some";

export interface Ticking {
  pageState: TickState;
  togglePage: () => void;
  /** Ticks or unticks one row; with Shift, every row from the last one clicked, to match it. */
  toggle: (index: number, shift: boolean) => void;
  clear: () => void;
}

/** Ticking for lists that aren't a DataTable (e.g. the khata's party list): the same keys and rules. */
export function useTicking<T>(rows: T[], getRowId: (row: T) => string, selection?: DataTableSelection): Ticking {
  const anchor = React.useRef<number | null>(null);
  const selected = selection?.selected;
  const onChange = selection?.onChange;
  const ids = rows.map(getRowId);
  const onPage = selected ? ids.filter((id) => selected.has(id)).length : 0;
  const pageState: TickState = onPage === 0 ? "off" : onPage === ids.length ? "on" : "some";

  // Esc clears the ticks, unless something else (a dialog, a menu) already used the key.
  const any = (selected?.size ?? 0) > 0;
  React.useEffect(() => {
    if (!any || !onChange) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onChange(new Set());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [any, onChange]);

  return {
    pageState,
    togglePage: () => {
      if (!selected || !onChange) return;
      const next = new Set(selected);
      for (const id of ids) {
        if (pageState === "on") next.delete(id);
        else next.add(id);
      }
      onChange(next);
    },
    toggle: (index, shift) => {
      if (!selected || !onChange) return;
      const on = !selected.has(ids[index]!);
      const from = shift && anchor.current != null ? Math.min(anchor.current, index) : index;
      const to = shift && anchor.current != null ? Math.max(anchor.current, index) : index;
      const next = new Set(selected);
      for (let i = from; i <= to; i++) {
        if (on) next.add(ids[i]!);
        else next.delete(ids[i]!);
      }
      anchor.current = index;
      onChange(next);
    },
    clear: () => onChange?.(new Set()),
  };
}

export function TickBox({ state, label, onChange }: { state: TickState; label: string; onChange: (shift: boolean) => void }) {
  const ref = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === "some";
  }, [state]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={state === "on"}
      onChange={() => undefined}
      onClick={(e) => {
        e.stopPropagation();
        onChange(e.shiftKey);
      }}
      className="h-4 w-4 cursor-pointer rounded accent-accent-600 align-middle"
    />
  );
}

/** The header while rows are ticked: the page tick box, the screen's count and actions, and ✕ to clear. */
export function SelectionBar({ selection, tick }: { selection: DataTableSelection; tick: Ticking }) {
  return (
    <div className="flex min-h-[44px] flex-1 items-center gap-3 bg-accent-50/60 py-1.5 pe-2 ps-4 text-body text-neutral-900">
      <TickBox state={tick.pageState} label={selection.selectPageLabel} onChange={tick.togglePage} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{selection.bar}</div>
      <button
        type="button"
        onClick={tick.clear}
        aria-label={selection.clearLabel}
        className="rounded-full p-1.5 text-neutral-500 hover:bg-white hover:text-neutral-800"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function SortButton<T>({ col, sort }: { col: DataTableColumn<T>; sort: DataTableSort }) {
  const active = sort.key === col.key;
  const Icon = !active ? ChevronsUpDown : sort.direction === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={() => sort.onChange(col.key, active && sort.direction === "asc" ? "desc" : "asc")}
      className={cn(
        "-mx-1 inline-flex items-center gap-1 rounded px-1 uppercase tracking-wide hover:text-neutral-800",
        col.align === "end" && "flex-row-reverse",
        active && "text-neutral-800",
      )}
    >
      {col.header}
      <Icon className={cn("h-3.5 w-3.5", !active && "opacity-50")} aria-hidden="true" />
    </button>
  );
}

function Pager({ pagination }: { pagination: DataTablePagination }) {
  const { summary, pageSize } = pagination;
  if (pagination.pageCount <= 1 && !summary) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-100 px-4 py-3">
      <span className="text-caption text-neutral-500">{summary ?? `Page ${pagination.page} of ${pagination.pageCount}`}</span>
      <div className="flex items-center gap-2">
        {pageSize}
        {pagination.pageCount > 1 && (
          <>
            {summary && (
              <span className="px-1 text-caption tabular-nums text-neutral-500">
                {pagination.page} / {pagination.pageCount}
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              aria-label={pagination.previousLabel}
              disabled={pagination.page <= 1}
              onClick={() => pagination.onPageChange(pagination.page - 1)}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              variant="outline"
              size="sm"
              aria-label={pagination.nextLabel}
              disabled={pagination.page >= pagination.pageCount}
              onClick={() => pagination.onPageChange(pagination.page + 1)}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </>
        )}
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

/** Nothing to show; a lone "—" (a table's empty cell) is left out of a card's line too. */
const blank = (node: React.ReactNode) => node === null || node === undefined || node === false || node === "" || node === "—";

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

/** Press and hold a card this long to start ticking (phones have no Shift or hover). */
const HOLD_MS = 450;

/** Phones: press and hold a row to start ticking; the tap that ends the hold is then ignored. */
export function useHoldToTick(onHold: (index: number) => void) {
  const hold = React.useRef<{ timer: number; fired: boolean } | null>(null);
  const end = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
  };
  return {
    handlers: (index: number) => ({
      onPointerDown: () => {
        end();
        hold.current = {
          fired: false,
          timer: window.setTimeout(() => {
            hold.current = { timer: 0, fired: true };
            onHold(index);
          }, HOLD_MS),
        };
      },
      onPointerUp: end,
      onPointerLeave: end,
      onPointerCancel: end,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    }),
    /** True once, for the click that ends a hold. */
    consumeHold: () => {
      if (!hold.current?.fired) return false;
      hold.current = null;
      return true;
    },
  };
}

function CardList<T>({
  columns,
  rows,
  getRowId,
  onRowClick,
  isRowClickable,
  totals,
  selection,
  tick,
}: Pick<DataTableProps<T>, "columns" | "rows" | "getRowId" | "onRowClick" | "isRowClickable" | "totals" | "selection"> & {
  tick: Ticking;
}) {
  const hold = useHoldToTick((index) => tick.toggle(index, false));
  const ticking = !!selection && selection.selected.size > 0;
  const { title, values, details, actions } = slotsFor(columns);
  const totalDetails = totals
    ? details.filter((c) => !blank(totals.values[c.key])).map((c) => ({ ...c, mobile: "labelled" as const }))
    : [];
  const valueLine = (cell: (c: DataTableColumn<T>) => React.ReactNode) => values.map((c) => cell(c)).filter((n) => !blank(n));
  return (
    <ul role="list">
      {rows.map((row, index) => {
        const id = getRowId(row);
        const clickable = !!onRowClick && (isRowClickable ? isRowClickable(row) : true);
        const ticked = !!selection?.selected.has(id);
        const cell = (c: DataTableColumn<T>) => (c.mobileRender ?? c.render)(row);
        const shownValues = valueLine(cell);
        return (
          <li
            key={id}
            aria-selected={selection ? ticked : undefined}
            {...(selection && hold.handlers(index))}
            onClick={() => {
              // The hold already ticked it; while ticking, a tap ticks instead of opening.
              if (hold.consumeHold()) return;
              if (ticking) tick.toggle(index, false);
              else if (clickable) onRowClick!(row);
            }}
            className={cn(
              "flex flex-col gap-1 border-t border-neutral-100 px-4 py-3 text-body first:border-t-0",
              selection && "select-none",
              ticked && "bg-accent-50/60",
              (clickable || ticking) && "cursor-pointer active:bg-neutral-50",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              {ticking && (
                <span className="pt-0.5" onClick={(e) => e.stopPropagation()}>
                  <TickBox
                    state={ticked ? "on" : "off"}
                    label={selection!.selectRowLabel}
                    onChange={() => tick.toggle(index, false)}
                  />
                </span>
              )}
              <div className="min-w-0 flex-1 font-medium text-neutral-900">{title && cell(title)}</div>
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
