import { useFinancialYearStartMonth } from "../../../lib/use-financial-year";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ArrowDown, ArrowUp, Columns3 } from "lucide-react";
import { DataTable, Drawer, SkeletonRows, cn } from "@business-suite/ui";
import { formatMoney, now } from "@business-suite/types";
import { percentChange, presetRange, type ColumnsMode, type PeriodPreset, type Range } from "@business-suite/core/client";
import type { BooksLine, BooksLinesQuery, StatementRow } from "@business-suite/core";
import { QueryView } from "../../../components/QueryStates";
import { ChoiceFilter, DateRangeButton } from "../../../components/ListToolbar";
import { formatDateLabel } from "../../../lib/date-range";
import { csvMoney } from "../../../lib/csv";
import type { TableColumn } from "../../../lib/spreadsheet";

/** The shop's financial year start month (1–12), July until the session has loaded. */
/** A books period (end inclusive) from a screen range (end exclusive). */
export const toPeriod = (r: Range) => ({ start: r.start, end: r.end - 1 });

/** "Nov 2026", "FY 2026–27", or "01 Nov 2026 – 15 Nov 2026". */
export function usePeriodLabel() {
  const { i18n, t } = useTranslation("books");
  const fyMonth = useFinancialYearStartMonth();
  return (r: Range) => {
    const start = new Date(r.start);
    const end = new Date(r.end);
    const wholeMonths = start.getDate() === 1 && end.getDate() === 1;
    const months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
    if (wholeMonths && months === 1)
      return new Intl.DateTimeFormat(i18n.language, {
        month: "short",
        year: "numeric",
      }).format(start);
    if (wholeMonths && months === 12 && start.getMonth() === fyMonth - 1) {
      return fyMonth === 1
        ? t("fy", { years: start.getFullYear() })
        : t("fy", {
            years: `${start.getFullYear()}–${String(end.getFullYear()).slice(2)}`,
          });
    }
    return `${formatDateLabel(r.start)} – ${formatDateLabel(r.end - 1)}`;
  };
}

export interface PeriodChoice {
  range: Range;
  columns: ColumnsMode;
}

export function initialPeriod(
  fyStartMonth: number,
  columns: ColumnsMode = "previous",
  preset: PeriodPreset = "thisMonth",
): PeriodChoice {
  return { range: presetRange(preset, now(), fyStartMonth), columns };
}

const COLUMN_MODES = ["single", "previous", "lastYear", "months", "years"] as const;

/** Header chips: the date (quick picks or custom) and the columns (one period, compare, month by month, year by year). */
export function PeriodControls({
  value,
  onChange,
  columns = true,
}: {
  value: PeriodChoice;
  onChange: (value: PeriodChoice) => void;
  /** Off for reports of one period only (sales tax). */
  columns?: boolean;
}) {
  const { t } = useTranslation("books");
  return (
    <>
      <DateRangeButton range={value.range} onChange={(range) => onChange({ ...value, range })} />
      {columns && (
        <ChoiceFilter
          label={t("columns.label")}
          icon={Columns3}
          active={value.columns !== "single"}
          options={COLUMN_MODES.map((c) => ({
            value: c,
            label: t(`columns.${c}`),
          }))}
          value={value.columns}
          onChange={(c) => onChange({ ...value, columns: c })}
        />
      )}
    </>
  );
}

/** "↑ 12%" / "↓ 5%" in words for screen readers; green when the change is good news. */
export function Change({ now, before, goodWhenUp = true }: { now: number; before: number; goodWhenUp?: boolean }) {
  const { t } = useTranslation("books");
  const pct = percentChange(now, before);
  if (pct === null || pct === 0) return <span className="text-neutral-400">{pct === 0 ? t("change.same") : "—"}</span>;
  const up = pct > 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={cn("inline-flex items-center gap-0.5 tabular-nums", good ? "text-success-600" : "text-danger-600")}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{t(up ? "change.up" : "change.down")}</span>
      {Math.abs(pct)}%
    </span>
  );
}

export type StatementBlock =
  | {
      kind: "section";
      key: string;
      title: string;
      /** The standard accounting name, in small text. */
      hint?: string;
      sign: "+" | "−" | "";
      rows: StatementRow[];
      totals: number[];
      goodWhenUp?: boolean;
    }
  | {
      kind: "result";
      key: string;
      title: string;
      hint?: string;
      amounts: number[];
      strong?: boolean;
      goodWhenUp?: boolean;
    };

/**
 * One statement as a real table: a column per period, a change column when comparing two,
 * section totals, worked-out lines, and rows that open what's behind them.
 */
const single = (b: Extract<StatementBlock, { kind: "section" }>) => b.rows.length === 1 && b.rows[0]!.name === b.title;

export function StatementTable({
  caption,
  columns,
  compare,
  blocks,
  onOpen,
}: {
  caption: string;
  columns: string[];
  /** Two columns to compare: shows the change. */
  compare: boolean;
  blocks: StatementBlock[];
  /** Opens a row's figure for a column; rows it returns false for aren't clickable. */
  onOpen?: {
    can: (row: StatementRow, block: string) => boolean;
    open: (row: StatementRow, block: string, column: number) => void;
  };
}) {
  const { t } = useTranslation("books");
  const money = (v: number) => formatMoney(v);
  /** A zero reads as a dash so the figures that matter stand out (screen readers still hear the amount). */
  const figure = (v: number) => (v === 0 ? <span aria-label={money(0)}>—</span> : money(v));
  const cell = (row: StatementRow, block: string, v: number, i: number) =>
    onOpen?.can(row, block) && v !== 0 ? (
      <button
        type="button"
        onClick={() => onOpen.open(row, block, i)}
        aria-label={t("open", {
          name: row.name,
          column: columns[i],
          amount: money(v),
        })}
        className="rounded px-1 text-accent-700 underline decoration-dotted underline-offset-4 hover:bg-accent-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
      >
        {money(v)}
      </button>
    ) : (
      figure(v)
    );
  return (
    <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-neutral-900/5">
      <table className="w-full min-w-[32rem] text-body">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-neutral-200 text-caption uppercase tracking-wide text-neutral-500">
            <th scope="col" className="min-w-56 px-4 py-3 text-start font-medium">
              <span className="sr-only">{t("item")}</span>
            </th>
            {columns.map((c) => (
              <th key={c} scope="col" className="whitespace-nowrap px-4 py-3 text-end font-medium">
                {c}
              </th>
            ))}
            {compare && (
              <th scope="col" className="px-4 py-3 text-end font-medium">
                {t("change.title")}
              </th>
            )}
          </tr>
        </thead>
        {blocks.map((b) =>
          b.kind === "result" ? (
            <tbody key={b.key}>
              <tr className={cn("border-t border-neutral-200", b.strong && "bg-neutral-50")}>
                <th scope="row" className="px-4 py-3 text-start">
                  <span className={cn("block text-neutral-900", b.strong ? "font-bold" : "font-semibold")}>{b.title}</span>
                  {b.hint && <span className="block text-caption font-normal text-neutral-500">{b.hint}</span>}
                </th>
                {b.amounts.map((v, i) => (
                  <td
                    key={i}
                    className={cn(
                      "whitespace-nowrap px-4 py-3 text-end tabular-nums text-neutral-900",
                      b.strong ? "font-bold" : "font-semibold",
                    )}
                  >
                    {figure(v)}
                  </td>
                ))}
                {compare && (
                  <td className="px-4 py-3 text-end">
                    <Change now={b.amounts[0]!} before={b.amounts[1]!} goodWhenUp={b.goodWhenUp} />
                  </td>
                )}
              </tr>
            </tbody>
          ) : (
            <tbody key={b.key}>
              {/* A section with one line of the same name shows it once. */}
              <tr className="border-t border-neutral-200">
                <th scope="row" className="px-4 pb-1 pt-3 text-start">
                  <span className="block font-semibold text-neutral-900">
                    {b.sign && <span aria-hidden="true">{b.sign} </span>}
                    {b.title}
                  </span>
                  {b.hint && <span className="block text-caption font-normal text-neutral-500">{b.hint}</span>}
                </th>
                {b.totals.map((v, i) => (
                  <td key={i} className="whitespace-nowrap px-4 pb-1 pt-3 text-end font-semibold tabular-nums text-neutral-900">
                    {single(b) ? cell(b.rows[0]!, b.key, v, i) : figure(v)}
                  </td>
                ))}
                {compare && (
                  <td className="px-4 pb-1 pt-3 text-end">
                    <Change now={b.totals[0]!} before={b.totals[1]!} goodWhenUp={b.goodWhenUp} />
                  </td>
                )}
              </tr>
              {b.rows.length === 0 && (
                <tr>
                  <td colSpan={columns.length + (compare ? 2 : 1)} className="px-4 pb-3 ps-8 text-caption text-neutral-400">
                    {t("nothing")}
                  </td>
                </tr>
              )}
              {!single(b) &&
                b.rows.map((r) => (
                  <tr key={r.key} className="text-neutral-700">
                    <th scope="row" className="px-4 py-1.5 ps-8 text-start font-normal">
                      {r.name}
                    </th>
                    {r.amounts.map((v, i) => (
                      <td key={i} className="whitespace-nowrap px-4 py-1.5 text-end tabular-nums">
                        {cell(r, b.key, v, i)}
                      </td>
                    ))}
                    {compare && (
                      <td className="px-4 py-1.5 text-end text-caption">
                        <Change now={r.amounts[0]!} before={r.amounts[1]!} goodWhenUp={b.goodWhenUp} />
                      </td>
                    )}
                  </tr>
                ))}
            </tbody>
          ),
        )}
      </table>
    </div>
  );
}

/** The statement as spreadsheet rows: section, line, one column per period. */
export function statementExport(blocks: StatementBlock[], columns: string[], sectionHeader: string, lineHeader: string) {
  type Row = { section: string; line: string; amounts: number[] };
  const rows: Row[] = blocks.flatMap((b) =>
    b.kind === "result"
      ? [{ section: b.title, line: "", amounts: b.amounts }]
      : [
          { section: b.title, line: "", amounts: b.totals },
          ...b.rows.map((r) => ({
            section: b.title,
            line: r.name,
            amounts: r.amounts,
          })),
        ],
  );
  const cols: TableColumn<Row>[] = [
    { header: sectionHeader, get: (r) => r.section },
    { header: lineHeader, get: (r) => r.line },
    ...columns.map((c, i) => ({
      header: c,
      get: (r: Row) => csvMoney(r.amounts[i]!),
    })),
  ];
  return { cols, rows };
}

/** What's behind a figure: every entry with date, document and party, adding up to it. */
/** An amount in a table cell: left-to-right digits, aligned. */
export const money = (paisa: number) => (
  <span dir="ltr" className="tabular-nums">
    {formatMoney(paisa)}
  </span>
);

/** "Rs 1,200.00 Dr" / "Rs 300.00 Cr": a balance as accountants read it (+ debit, − credit). */
export function drCr(t: TFunction, paisa: number): string {
  if (paisa === 0) return formatMoney(0);
  return `${formatMoney(Math.abs(paisa))} ${paisa > 0 ? t("accountant:dr") : t("accountant:cr")}`;
}

/** What a journal entry was: a money entry by its kind ("Loan taken"), anything else by its document ("Sale"). */
export function entryKindLabel(t: TFunction, entry: Pick<BooksLine, "refType" | "kind">): string {
  return entry.kind
    ? t(`cashBank:money.kinds.${entry.kind}`)
    : t(`books:refTypes.${entry.refType}`, { defaultValue: entry.refType });
}

export function BooksLinesDrawer({
  open,
  title,
  query,
  sign,
  onClose,
}: {
  open: boolean;
  title: string;
  query: BooksLinesQuery | null;
  /** −1 for figures the report shows the other way round (income, what you owe). */
  sign: 1 | -1;
  onClose: () => void;
}) {
  const { t } = useTranslation(["books", "common", "cashBank"]);
  const result = useQuery({
    queryKey: ["books-lines", query],
    queryFn: () => window.api.getBooksLines(query!),
    enabled: open && !!query,
  });
  const what = (l: BooksLine) => [entryKindLabel(t, l), l.number, l.memo].filter(Boolean).join(" · ");
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title={title}>
      <QueryView query={result} loading={<SkeletonRows columns={3} />}>
        {(data) => (
          <div className="flex flex-col gap-3">
            <p className="text-body text-neutral-600">
              {t("books:linesTotal", {
                count: data.lines.length,
                amount: formatMoney(sign * data.lines.reduce((s, l) => s + l.amount, 0)),
              })}
            </p>
            {data.more && <p className="text-caption text-warning-700">{t("books:linesMore")}</p>}
            <DataTable<BooksLine>
              rows={data.lines}
              getRowId={(l) => l.id}
              emptyState={<p className="text-body text-neutral-500">{t("books:nothing")}</p>}
              columns={[
                {
                  key: "date",
                  header: t("common:date"),
                  render: (l) => formatDateLabel(l.date),
                },
                {
                  key: "what",
                  header: t("books:what"),
                  render: (l) => (
                    <span className="flex flex-col">
                      {what(l)}
                      {l.partyName && <span className="text-caption text-neutral-500">{l.partyName}</span>}
                    </span>
                  ),
                },
                {
                  key: "amount",
                  header: t("books:amount"),
                  align: "end",
                  render: (l) => <span className="tabular-nums">{formatMoney(sign * l.amount)}</span>,
                },
              ]}
            />
          </div>
        )}
      </QueryView>
    </Drawer>
  );
}
