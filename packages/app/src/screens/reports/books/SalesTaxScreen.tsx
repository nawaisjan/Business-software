import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Check, Percent, TriangleAlert } from "lucide-react";
import { formatMoney } from "@business-suite/types";
import type { SalesTaxReport, TaxRegister, TaxRegisterLine } from "@business-suite/core";
import type { TaxSummaryRow } from "@business-suite/core/client";
import { Card, DataTable, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { ReportShell } from "../../../components/ReportShell";
import { ToggleGroup } from "../../../components/ToggleGroup";
import { downloadTable, type TableFormat } from "../../../lib/spreadsheet";
import { csvMoney } from "../../../lib/csv";
import { formatDateLabel } from "../../../lib/date-range";
import { PeriodControls, initialPeriod, toPeriod } from "./BooksReportParts";
import { useFinancialYearStartMonth } from "../../../lib/use-financial-year";

type View = "summary" | TaxRegister;
/** A register line with its place in the list (the annex's Sr. column and the table's row id). */
type RegisterRow = TaxRegisterLine & { sr: number };
const numbered = (lines: TaxRegisterLine[]): RegisterRow[] => lines.map((l, i) => ({ ...l, sr: i + 1 }));

/** "18%", "Taxed before (18%)", "Exempt": a rate as the report and registers show it. */
function rateLabel(t: TFunction, row: Pick<TaxSummaryRow, "kind" | "rate"> | Pick<TaxRegisterLine, "kind" | "rate">): string {
  const rate = (row.rate ?? 0) / 100;
  if (row.kind === "charged") return t("salesTax:charged", { rate });
  return row.kind === "paid_before" ? t("salesTax:paidBefore", { rate }) : t("salesTax:exempt");
}

/**
 * Sales tax for a month (or any period): output and input tax per rate, the 90% cap, what to pay
 * FBR, a check against the books, and the sales and purchase registers exported in the
 * Annex-C / Annex-A layout (plans/research/sales-tax.md).
 */
export function SalesTaxScreen() {
  const { t } = useTranslation("salesTax");
  const fyMonth = useFinancialYearStartMonth();
  const [period, setPeriod] = React.useState(() => initialPeriod(fyMonth, "single", "lastMonth"));
  const [view, setView] = React.useState<View>("summary");
  const range = toPeriod(period.range);
  const report = useQuery({
    queryKey: ["sales-tax", range],
    queryFn: () => window.api.getSalesTaxReport(range),
  });
  const register = useQuery({
    queryKey: ["sales-tax-register", view, range],
    queryFn: () =>
      window.api.getSalesTaxRegister({
        register: view as TaxRegister,
        ...range,
      }),
    enabled: view !== "summary",
  });

  const exportRegister = async (which: TaxRegister, format: TableFormat) => {
    const { lines } = await window.api.getSalesTaxRegister({
      register: which,
      ...range,
    });
    downloadTable(
      which === "sales" ? "sales-register-annex-c" : "purchase-register-annex-a",
      annexColumns(t, which),
      numbered(lines),
      format,
    );
  };

  return (
    <ReportShell
      title={t("title")}
      query={view === "summary" ? report : register}
      skeleton={{
        cards: view === "summary" ? 3 : 0,
        columns: view === "summary" ? 3 : 10,
      }}
      filters={<PeriodControls value={period} onChange={setPeriod} columns={false} />}
      toolbar={
        <ToggleGroup
          label={t("views.label")}
          value={view}
          onChange={setView}
          options={(["summary", "sales", "purchases"] as const).map((v) => ({
            value: v,
            label: t(`views.${v}`),
          }))}
        />
      }
      onExport={view === "summary" ? undefined : (format) => void exportRegister(view, format)}
    >
      {view === "summary"
        ? report.data && <Summary report={report.data} />
        : register.data && <Register lines={register.data.lines} more={register.data.more} />}
    </ReportShell>
  );
}

function Summary({ report }: { report: SalesTaxReport }) {
  const { t } = useTranslation("salesTax");
  const differs =
    Math.abs(report.outputTax + report.furtherTax - report.books.outputTax) + Math.abs(report.inputTax - report.books.inputTax);
  if (!report.output.length && !report.input.length) {
    return <EmptyState icon={Percent} title={t("empty.title")} description={t("empty.description")} />;
  }
  return (
    <div className="flex flex-col gap-6">
      <StatCard className="sm:grid-cols-3">
        <Stat
          label={t("toPay")}
          size="lg"
          value={report.toPay > 0 ? formatMoney(report.toPay) : t("nothingToPay")}
          tone={report.toPay > 0 ? "negative" : "neutral"}
        />
        <Stat label={t("outputTax")} value={formatMoney(report.outputTax)} />
        <Stat label={t("inputTax")} value={formatMoney(report.inputTax)} />
      </StatCard>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <RateTable title={t("output.title")} hint={t("output.hint")} rows={report.output} />
        <RateTable title={t("input.title")} hint={t("input.hint")} rows={report.input} />
      </div>

      <Card className="flex max-w-xl flex-col gap-2">
        <h2 className="text-body font-semibold text-neutral-900">{t("working.title")}</h2>
        <Line label={t("working.output")} paisa={report.outputTax} />
        {report.furtherTax !== 0 && <Line label={t("working.furtherTax")} paisa={report.furtherTax} />}
        <Line
          label={t("working.claimable")}
          hint={t("working.capHint", { percent: report.capPercent })}
          paisa={report.claimable}
          less
        />
        <Line label={t("working.toPay")} paisa={report.toPay} strong />
        {report.carriedForward > 0 && <Line label={t("working.carried")} paisa={report.carriedForward} />}
        <p className="text-caption text-neutral-500">{t("working.earlier")}</p>
        <p
          className={
            differs ? "flex items-start gap-2 text-body text-warning-700" : "flex items-center gap-2 text-body text-success-700"
          }
          role="status"
        >
          {differs ? (
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Check className="h-4 w-4" aria-hidden="true" />
          )}
          {differs ? t("books.differ", { amount: formatMoney(differs) }) : t("books.match")}
        </p>
      </Card>
    </div>
  );
}

/** A row of the working; `less` = taken off the line above ("− Rs 12.50"). */
function Line({
  label,
  hint,
  paisa,
  strong,
  less,
}: {
  label: string;
  hint?: string;
  paisa: number;
  strong?: boolean;
  less?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? "flex items-baseline justify-between gap-4 border-t border-neutral-200 pt-2 font-semibold"
          : "flex items-baseline justify-between gap-4"
      }
    >
      <span>
        {label}
        {hint && <span className="block text-caption font-normal text-neutral-500">{hint}</span>}
      </span>
      <span dir="ltr" className="tabular-nums">
        {less ? `− ${formatMoney(paisa)}` : formatMoney(paisa)}
      </span>
    </div>
  );
}

function RateTable({ title, hint, rows }: { title: string; hint: string; rows: TaxSummaryRow[] }) {
  const { t } = useTranslation("salesTax");
  const sum = (pick: (r: TaxSummaryRow) => number) => rows.reduce((s, r) => s + pick(r), 0);
  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="text-body font-semibold text-neutral-900">{title}</h2>
        <p className="text-caption text-neutral-500">{hint}</p>
      </div>
      <table className="w-full text-body">
        <thead>
          <tr className="border-b border-neutral-200 text-caption text-neutral-500">
            <th className="py-2 text-start font-medium">{t("rate")}</th>
            <th className="py-2 text-end font-medium">{t("value")}</th>
            <th className="py-2 text-end font-medium">{t("tax")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.kind}:${r.rate}`} className="border-b border-neutral-100">
              <td className="py-2">{rateLabel(t, r)}</td>
              <td dir="ltr" className="py-2 text-end tabular-nums">
                {formatMoney(r.taxable)}
              </td>
              <td dir="ltr" className="py-2 text-end tabular-nums">
                {r.kind === "charged" ? formatMoney(r.tax) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold">
            <td className="py-2">{t("total")}</td>
            <td dir="ltr" className="py-2 text-end tabular-nums">
              {formatMoney(sum((r) => r.taxable))}
            </td>
            <td dir="ltr" className="py-2 text-end tabular-nums">
              {formatMoney(sum((r) => r.tax))}
            </td>
          </tr>
        </tfoot>
      </table>
    </Card>
  );
}

function Register({ lines, more }: { lines: TaxRegisterLine[]; more: boolean }) {
  const { t } = useTranslation("salesTax");
  const rows = React.useMemo(() => numbered(lines), [lines]);
  const hasFurtherTax = lines.some((l) => l.furtherTax !== 0);
  const money = (paisa: number) => (
    <span dir="ltr" className="tabular-nums">
      {formatMoney(paisa)}
    </span>
  );
  return (
    <div className="flex flex-col gap-3">
      {more && (
        <p className="text-caption text-neutral-600" role="status">
          {t("register.more", { count: lines.length })}
        </p>
      )}
      <DataTable<RegisterRow>
        rows={rows}
        getRowId={(l) => String(l.sr)}
        emptyState={<EmptyState icon={Percent} title={t("empty.title")} description={t("empty.description")} />}
        columns={[
          {
            key: "date",
            header: t("register.date"),
            render: (l) => formatDateLabel(l.date),
          },
          {
            key: "document",
            header: t("register.document"),
            render: (l) => t(`documents.${l.document}`),
          },
          {
            key: "number",
            header: t("register.number"),
            render: (l) => l.number ?? "—",
          },
          {
            key: "party",
            header: t("register.party"),
            render: (l) => <span dir="auto">{l.partyName ?? "—"}</span>,
          },
          {
            key: "taxId",
            header: t("register.taxId"),
            render: (l) => l.partyTaxId ?? "—",
          },
          {
            key: "item",
            header: t("register.item"),
            render: (l) => <span dir="auto">{l.itemName}</span>,
          },
          {
            key: "qty",
            header: t("register.qty"),
            align: "end",
            render: (l) => <span className="tabular-nums">{l.qty}</span>,
          },
          {
            key: "value",
            header: t("register.value"),
            align: "end",
            render: (l) => money(l.value),
          },
          {
            key: "rate",
            header: t("register.rate"),
            align: "end",
            render: (l) => rateLabel(t, l),
          },
          {
            key: "tax",
            header: t("register.tax"),
            align: "end",
            render: (l) => money(l.tax),
          },
          ...(hasFurtherTax
            ? [
                {
                  key: "furtherTax",
                  header: t("register.furtherTax"),
                  align: "end" as const,
                  render: (l: RegisterRow) => money(l.furtherTax),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

const CNIC = /^\d{5}-\d{7}-\d$/;

/** The FBR annex columns (Annex-C for sales, Annex-A for purchases): NTN and CNIC apart, plain numbers for Excel. */
function annexColumns(t: TFunction, which: TaxRegister) {
  return [
    { header: t("salesTax:annex.sr"), get: (l: RegisterRow) => l.sr },
    {
      header: t("salesTax:annex.ntn"),
      get: (l: RegisterRow) => (l.partyTaxId && !CNIC.test(l.partyTaxId) ? l.partyTaxId : ""),
    },
    {
      header: t("salesTax:annex.cnic"),
      get: (l: RegisterRow) => (l.partyTaxId && CNIC.test(l.partyTaxId) ? l.partyTaxId : ""),
    },
    {
      header: t("salesTax:annex.name"),
      get: (l: RegisterRow) => l.partyName ?? "",
    },
    {
      header: t("salesTax:annex.documentType"),
      get: (l: RegisterRow) => t(`salesTax:documents.${l.document}`),
    },
    {
      header: t("salesTax:annex.documentNumber"),
      get: (l: RegisterRow) => l.number ?? "",
    },
    {
      header: t("salesTax:annex.documentDate"),
      get: (l: RegisterRow) => formatDateLabel(l.date),
    },
    {
      header: t("salesTax:annex.description"),
      get: (l: RegisterRow) => l.itemName,
    },
    { header: t("salesTax:annex.quantity"), get: (l: RegisterRow) => l.qty },
    {
      header: t("salesTax:annex.rate"),
      get: (l: RegisterRow) => rateLabel(t, l),
    },
    {
      header: t("salesTax:annex.value"),
      get: (l: RegisterRow) => csvMoney(l.value),
    },
    {
      header: t("salesTax:annex.tax"),
      get: (l: RegisterRow) => csvMoney(l.tax),
    },
    ...(which === "sales" ? [{ header: t("salesTax:annex.furtherTax"), get: (l: RegisterRow) => csvMoney(l.furtherTax) }] : []),
  ];
}
