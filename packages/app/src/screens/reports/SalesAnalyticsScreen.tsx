import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { BarChart3 } from "lucide-react";
import { BarChart, Card, DeltaBadge, EmptyState, Stat, StatCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { percentChange } from "@business-suite/core/client";
import type { SalesAnalytics } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { getThisMonthRange } from "../../lib/date-range";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

/** The change as a pill + "vs previous period" (or a note when there was nothing before). */
function Change({ now, before }: { now: number; before: number }) {
  const { t } = useTranslation("reports");
  const pct = percentChange(now, before);
  if (pct === null) return now > 0 ? <span>{t("analytics.noPrevious")}</span> : null;
  return (
    <>
      <DeltaBadge change={pct} upLabel={t("analytics.up")} downLabel={t("analytics.down")} />
      <span>{t("analytics.upVsPrevious")}</span>
    </>
  );
}

/**
 * How sales are going (plans/research/insights.md): headline numbers against the previous
 * period, sales per day, the busiest hours, best sellers, best customers and how they pay.
 */
export function SalesAnalyticsScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const [range, setRange] = React.useState(getThisMonthRange);
  const query = useQuery({
    queryKey: ["reports", "analytics", range.start, range.end],
    queryFn: () => window.api.getSalesAnalytics(range.start, range.end),
  });
  const a = query.data;

  return (
    <ReportShell
      title={t("reports:analytics.title")}
      range={range}
      onRangeChange={setRange}
      query={query}
      skeleton={{ cards: 4, columns: 4 }}
      summary={
        a && (
          <StatCard className="sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label={t("reports:analytics.netSales")}
              value={formatMoney(a.current.netSales)}
              detail={<Change now={a.current.netSales} before={a.previous.netSales} />}
            />
            <Stat
              label={t("reports:analytics.bills")}
              value={String(a.current.bills)}
              detail={<Change now={a.current.bills} before={a.previous.bills} />}
            />
            <Stat
              label={t("reports:analytics.avgBill")}
              value={formatMoney(a.current.avgBill)}
              detail={<Change now={a.current.avgBill} before={a.previous.avgBill} />}
            />
            <Stat
              label={t("reports:analytics.itemsSold")}
              value={String(a.current.itemsSold)}
              detail={<Change now={a.current.itemsSold} before={a.previous.itemsSold} />}
            />
          </StatCard>
        )
      }
    >
      {a &&
        (a.current.bills === 0 ? (
          <EmptyState
            icon={BarChart3}
            title={t("reports:analytics.emptyTitle")}
            description={t("reports:analytics.emptyDescription")}
          />
        ) : (
          <Body a={a} />
        ))}
    </ReportShell>
  );
}

function Body({ a }: { a: SalesAnalytics }) {
  const { t } = useTranslation(["reports", "common"]);
  const dayLabel = (ms: number) =>
    new Date(ms).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
    });
  const busiest = a.byHour.indexOf(Math.max(...a.byHour));
  const bestDay = a.byWeekday.indexOf(Math.max(...a.byWeekday));
  const paid = [
    ...a.payments.map((p) => ({ name: p.accountName, amount: p.amount })),
    ...(a.onKhata > 0 ? [{ name: t("reports:analytics.onKhata"), amount: a.onKhata }] : []),
  ];
  const paidTotal = paid.reduce((s, p) => s + p.amount, 0);

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-3">
        <h2 className="text-body font-semibold text-neutral-900">{t("reports:analytics.daily")}</h2>
        <BarChart
          label={t("reports:analytics.daily")}
          formatValue={formatMoney}
          data={a.daily.map((d) => ({
            key: String(d.day),
            label: dayLabel(d.day),
            value: d.netSales,
          }))}
        />
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <div>
            <h2 className="text-body font-semibold text-neutral-900">{t("reports:analytics.byHour")}</h2>
            <p className="text-caption text-neutral-500">
              {t("reports:analytics.busiest", {
                hour: `${String(busiest).padStart(2, "0")}:00`,
                day: t(`reports:analytics.weekdays.${WEEKDAYS[bestDay]}`),
              })}
            </p>
          </div>
          <BarChart
            label={t("reports:analytics.byHour")}
            formatValue={formatMoney}
            labelEvery={3}
            data={a.byHour.map((value, h) => ({
              key: String(h),
              label: `${String(h).padStart(2, "0")}:00`,
              value,
            }))}
          />
        </Card>

        <Card className="flex flex-col gap-3">
          <h2 className="text-body font-semibold text-neutral-900">{t("reports:analytics.paymentMix")}</h2>
          <ul className="flex flex-col gap-3">
            {paid.map((p) => (
              <li key={p.name} className="flex flex-col gap-1">
                <div className="flex justify-between text-body">
                  <span>{p.name}</span>
                  <span className="tabular-nums">
                    {formatMoney(p.amount)}{" "}
                    <span className="text-caption text-neutral-500">
                      {paidTotal ? Math.round((p.amount / paidTotal) * 100) : 0}%
                    </span>
                  </span>
                </div>
                <div className="h-2 rounded-full bg-neutral-100" aria-hidden="true">
                  <div
                    className="h-2 rounded-full bg-accent-500"
                    style={{
                      width: `${paidTotal ? (p.amount / paidTotal) * 100 : 0}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <RankedList
          title={t("reports:analytics.topItems")}
          rows={a.topItems.map((i) => ({
            key: i.itemId,
            name: i.name,
            meta: t("reports:analytics.unitsSold", { count: i.qty }),
            amount: i.sales,
          }))}
        />
        <RankedList
          title={t("reports:analytics.topCustomers")}
          empty={t("reports:analytics.noCustomers")}
          rows={a.topCustomers.map((c) => ({
            key: c.partyId,
            name: c.name,
            meta: t("reports:analytics.billCount", { count: c.bills }),
            amount: c.sales,
          }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <RankedList
          title={t("reports:analytics.byStaff")}
          rows={a.byStaff.map((p) => ({
            key: p.userId ?? "unknown",
            name: p.name == null ? t("reports:staffUnknown") : p.left ? t("reports:staffLeft", { name: p.name }) : p.name,
            meta: t("reports:analytics.staffMeta", {
              bills: t("reports:analytics.billCount", { count: p.bills }),
              avg: formatMoney(p.avgBill),
            }),
            amount: p.sales,
          }))}
        />
      </div>
    </div>
  );
}

function RankedList({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: { key: string; name: string; meta: string; amount: number }[];
  empty?: string;
}) {
  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-body font-semibold text-neutral-900">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-body text-neutral-500">{empty}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-neutral-100">
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-center justify-between gap-3 py-2">
              <span className="flex items-center gap-3">
                <span className="w-5 text-caption tabular-nums text-neutral-400">{i + 1}</span>
                <span className="flex flex-col">
                  <span className="text-body text-neutral-900">{r.name}</span>
                  <span className="text-caption text-neutral-500">{r.meta}</span>
                </span>
              </span>
              <span className="tabular-nums text-body">{formatMoney(r.amount)}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
