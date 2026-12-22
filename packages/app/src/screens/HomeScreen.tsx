import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router-dom";
import { ArrowRight, CalendarDays, Eye, EyeOff, Package, Plus, ScanLine, Store, Wallet } from "lucide-react";
import {
  BarChart,
  Button,
  Card,
  CardTitle,
  cn,
  DeltaBadge,
  Skeleton,
  SkeletonCard,
  Stat,
  STAT_CELL,
  StatStrip,
} from "@business-suite/ui";
import { HOME_PERIODS, homeRanges, percentChange, type HomePeriod } from "@business-suite/core/client";
import type { HomeOverview } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { AlertList, useAlertItems } from "../components/Alerts";
import { BranchFilter, useBranchView } from "../components/BranchFilter";
import { ChoiceFilter } from "../components/ListToolbar";
import { PageHeader } from "../components/PageHeader";
import { QuickTiles } from "../components/PhoneNav";
import { RecoveryCodeCard } from "../components/RecoveryCode";
import { useCan } from "../lib/use-can";
import { useHideAmounts, useMoney } from "../lib/hide-amounts";
import { formatTimeLabel } from "../lib/date-range";
import { toPeriod } from "./reports/books/BooksReportParts";
import { useFinancialYearStartMonth } from "../lib/use-financial-year";
import { now } from "@business-suite/types";

/**
 * Home (plans/research/home-dashboard.md, "Visual redesign"): the owner's dashboard. One sales
 * strip whose figures switch the chart, one money strip, then best sellers, what needs attention
 * and the accounts. A cashier sees today's sales and their shift. Figures come from the books, so
 * Home always agrees with the reports.
 */
export function HomeScreen() {
  const { t } = useTranslation("home");
  const owner = useCan("costs.view");
  const canSell = useCan("sales.create");
  const hasHome = useCan("dashboard.view");
  const [period, setPeriod] = React.useState<HomePeriod>("today");
  // No dashboard (Stock Keeper): the day starts on Items.
  if (!hasHome) return <Navigate to="/items" replace />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        toolbar={
          owner && (
            <>
              <ChoiceFilter
                label={t("period.label")}
                icon={CalendarDays}
                value={period}
                onChange={setPeriod}
                options={HOME_PERIODS.map((p) => ({ value: p, label: t(`period.${p}`) }))}
              />
              <BranchFilter />
            </>
          )
        }
        actions={
          <>
            <HideAmountsButton />
            {canSell && (
              // Phones: the "+" button has New sale.
              <Button asChild size="sm" className="max-md:hidden">
                <Link to="/pos">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  {t("newSale")}
                </Link>
              </Button>
            )}
          </>
        }
      />
      <RecoveryCodeCard />
      <QuickTiles />
      {owner ? <OwnerHome period={period} /> : <CashierHome />}
    </div>
  );
}

/** The privacy eye: hides money on this screen, on this device. */
function HideAmountsButton() {
  const { t } = useTranslation("home");
  const { hidden, toggle } = useHideAmounts();
  const label = hidden ? t("showAmounts") : t("hideAmounts");
  const Icon = hidden ? EyeOff : Eye;
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-9 w-9"
      onClick={toggle}
      aria-pressed={hidden}
      aria-label={label}
      title={label}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}

function OwnerHome({ period }: { period: HomePeriod }) {
  const fyMonth = useFinancialYearStartMonth();
  // Worked out once per choice, so the query key stays put while the screen is open.
  const ranges = React.useMemo(() => homeRanges(period, now(), fyMonth), [period, fyMonth]);
  const { branchId } = useBranchView();
  const query = useQuery({
    queryKey: ["home-overview", period, ranges.current.start, branchId],
    queryFn: () =>
      window.api.getHomeOverview({
        current: toPeriod(ranges.current),
        previous: toPeriod(ranges.previous),
        bars: ranges.bars.map(toPeriod),
        asOf: ranges.current.end - 1,
        branchId,
      }),
  });
  return (
    <QueryView query={query} loading={<HomeSkeleton />}>
      {(data) =>
        isNewShop(data) ? <FirstSteps /> : <Overview data={data} period={period} bars={ranges.bars} barsBy={ranges.barsBy} />
      }
    </QueryView>
  );
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-6">
        <div className="grid grid-cols-2 gap-6 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-7 w-28" />
            </div>
          ))}
        </div>
        <Skeleton className="h-40 w-full" />
      </Card>
      <SkeletonCard />
    </div>
  );
}

/** Nothing recorded yet: the first steps instead of a wall of zeros. */
const isNewShop = (d: HomeOverview) =>
  d.sales.every((v) => v === 0) &&
  d.cashBank.length === 0 &&
  d.stockValue === 0 &&
  d.customersOwe.total === 0 &&
  d.youOwe.total === 0;

type Figure = "sales" | "profit" | "expenses" | "bills";

/** The sales strip: each figure, the report behind it, and whether "up" is good news. */
const FIGURES: { key: Figure; report: string; goodWhenUp: boolean }[] = [
  { key: "sales", report: "/reports/analytics", goodWhenUp: true },
  { key: "profit", report: "/reports/money-you-made", goodWhenUp: true },
  { key: "expenses", report: "/reports/expenses-by-category", goodWhenUp: false },
  { key: "bills", report: "/sales", goodWhenUp: true },
];

/** Cells of a strip: 2 across on a phone, 4 on a wide screen. */
// Two columns from the smallest phone (tiles), four on wide screens.
const STRIP4 = "grid-cols-2 lg:grid-cols-4";
function Overview({
  data,
  period,
  bars,
  barsBy,
}: {
  data: HomeOverview;
  period: HomePeriod;
  bars: { start: number }[];
  barsBy: "day" | "month";
}) {
  const { t, i18n } = useTranslation("home");
  const money = useMoney();
  const canReports = useCan("reports.view");
  const canCash = useCan("accounts.manage");
  const [shown, setShown] = React.useState<Figure>("sales");
  const cashTotal = data.cashBank.reduce((s, a) => s + a.balance, 0);
  const figure = FIGURES.find((f) => f.key === shown)!;
  const format = shown === "bills" ? (n: number) => n.toLocaleString("en-PK") : money;
  const valueOf = (key: Figure) => {
    const now = data[key][0];
    if (key === "bills") return now.toLocaleString("en-PK");
    return key === "profit" && now < 0 ? t("loss", { amount: money(-now) }) : money(now);
  };
  const barLabel = (start: number) =>
    new Date(start).toLocaleDateString(
      i18n.language === "en" ? "en-GB" : i18n.language,
      barsBy === "day" ? { day: "numeric", month: "short" } : { month: "short" },
    );
  const chartTitle = t(`chart.${barsBy}`, { name: t(shown) });

  return (
    <div className="flex flex-col gap-6">
      <Card className="overflow-hidden p-0">
        <StatStrip className={STRIP4}>
          {FIGURES.map((f) => (
            <button
              key={f.key}
              type="button"
              aria-pressed={shown === f.key}
              onClick={() => setShown(f.key)}
              className={cn(
                STAT_CELL,
                "relative",
                shown === f.key && "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent-600",
              )}
            >
              <Stat
                tile
                label={t(f.key)}
                value={valueOf(f.key)}
                size={f.key === "sales" ? "lg" : "md"}
                tone={f.key === "profit" && data.profit[0] < 0 ? "negative" : "neutral"}
                detail={<Compare pair={data[f.key]} period={period} goodWhenUp={f.goodWhenUp} />}
              />
            </button>
          ))}
        </StatStrip>
        <div className="flex flex-col gap-3 border-t border-neutral-200 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle>{chartTitle}</CardTitle>
              {shown === "sales" && <p className="text-caption text-neutral-500">{t("chart.hint")}</p>}
            </div>
            {canReports && <MoreLink to={figure.report}>{t("chart.report")}</MoreLink>}
          </div>
          <BarChart
            label={chartTitle}
            formatValue={format}
            data={data.chart[shown].map((value, i) => ({
              key: String(bars[i]!.start),
              label: barLabel(bars[i]!.start),
              value,
            }))}
          />
        </div>
      </Card>

      {/* Phones: what needs doing comes right after the day's figures. */}
      <div className="lg:hidden">
        <Attention />
      </div>

      <Card className="overflow-hidden p-0">
        <StatStrip className={STRIP4}>
          <Link to={canCash ? "/cash-bank" : "/reports/own-and-owe"} className={STAT_CELL}>
            <Stat tile label={t("cashBank")} value={money(cashTotal)} detail={t("inAccounts", { count: data.cashBank.length })} />
          </Link>
          <Link to={canReports ? "/reports/ageing" : "/customers"} className={STAT_CELL}>
            <Stat
              tile
              label={t("customersOwe")}
              value={money(data.customersOwe.total)}
              detail={
                data.customersOwe.overdue > 0 ? (
                  <span className="text-warning-700">{t("overdue", { amount: money(data.customersOwe.overdue) })}</span>
                ) : (
                  t("noneOverdue")
                )
              }
            />
          </Link>
          <Link to="/suppliers" className={STAT_CELL}>
            <Stat
              tile
              label={t("youOwe")}
              value={money(data.youOwe.total)}
              detail={data.youOwe.total > 0 ? t("toSuppliers", { count: data.youOwe.suppliers }) : t("nothingToPay")}
            />
          </Link>
          <Link to="/reports/stock-movement" className={STAT_CELL}>
            <Stat tile label={t("stockValue")} value={money(data.stockValue)} detail={t("atCost")} />
          </Link>
        </StatStrip>
      </Card>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        <BestSellers rows={data.bestSellers} className="lg:col-span-2" />
        <div className="flex flex-col gap-6">
          <div className="max-lg:hidden">
            <Attention />
          </div>
          <Accounts accounts={data.cashBank} />
        </div>
      </div>
    </div>
  );
}

/** "View report →": a quiet link in a panel's corner. */
function MoreLink({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to} className="inline-flex shrink-0 items-center gap-1 text-caption font-medium text-accent-700 hover:underline">
      {children}
      <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
    </Link>
  );
}

/** The change as a pill plus "vs yesterday"; "Nothing to compare yet" when there was nothing before. */
function Compare({
  pair: [now, before],
  period,
  goodWhenUp,
}: {
  pair: [number, number];
  period: HomePeriod;
  goodWhenUp: boolean;
}) {
  const { t } = useTranslation("home");
  const pct = percentChange(now, before);
  if (pct === null && now !== 0) return <>{t("new")}</>;
  return (
    <>
      <DeltaBadge change={pct ?? 0} goodWhenUp={goodWhenUp} upLabel={t("up")} downLabel={t("down")} />
      <span>{t(`vs.${period}`)}</span>
    </>
  );
}

/** A dashboard panel: a calm title, an optional link in its corner, then the content. */
function Panel({
  title,
  more,
  className,
  children,
}: {
  title: string;
  more?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className={cn("flex flex-col gap-3", className)}>
      <div className="flex items-center justify-between gap-4">
        <CardTitle>{title}</CardTitle>
        {more}
      </div>
      {children}
    </Card>
  );
}

/** "Needs attention": the same list as the bell (components/Alerts.tsx). */
function Attention() {
  const { t } = useTranslation("home");
  const { items, loading } = useAlertItems();
  if (loading) return <SkeletonCard />;
  return (
    <Panel title={t("attention.title")}>
      <AlertList items={items} />
    </Panel>
  );
}

function BestSellers({ rows, className }: { rows: HomeOverview["bestSellers"]; className?: string }) {
  const { t } = useTranslation("home");
  const money = useMoney();
  return (
    <Panel title={t("bestSellers.title")} className={className}>
      {rows.length === 0 ? (
        <p className="text-body text-neutral-500">{t("bestSellers.empty")}</p>
      ) : (
        <ol className="flex flex-col divide-y divide-neutral-100">
          {rows.map((r, i) => (
            <li key={r.itemId} className="flex items-center justify-between gap-4 py-2.5 text-body">
              <span className="flex min-w-0 items-center gap-3">
                <span className="w-5 shrink-0 text-caption text-neutral-400 tabular-nums">{i + 1}</span>
                <span className="truncate text-neutral-900" dir="auto">
                  {r.name}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-6">
                <span className="text-caption text-neutral-500 tabular-nums">{t("bestSellers.sold", { qty: r.qty })}</span>
                <span dir="ltr" className="w-28 text-end font-medium tabular-nums text-neutral-900">
                  {money(r.sales)}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Panel>
  );
}

/** Each cash drawer, bank and wallet with money in it, and the way to Cash & Bank. */
function Accounts({ accounts }: { accounts: HomeOverview["cashBank"] }) {
  const { t } = useTranslation("home");
  const money = useMoney();
  const canCash = useCan("accounts.manage");
  return (
    <Panel title={t("accounts.title")} more={canCash && <MoreLink to="/cash-bank">{t("accounts.viewAll")}</MoreLink>}>
      {accounts.length === 0 ? (
        <p className="text-body text-neutral-500">{t("accounts.empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-neutral-100">
          {accounts.map((a) => (
            <li key={a.name} className="flex items-center justify-between gap-3 py-2.5 text-body">
              <span className="truncate text-neutral-700" dir="auto">
                {a.name}
              </span>
              <span dir="ltr" className="shrink-0 font-medium tabular-nums text-neutral-900">
                {money(a.balance)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function FirstSteps() {
  const { t } = useTranslation("home");
  const canBalances = useCan("accounting.manage");
  const canSettings = useCan("settings.manage");
  // Setup no longer asks for the shop's phone and address: offered here until one is filled in.
  const business = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() }).data?.business;
  const needsDetails = canSettings && !!business && !business.phone && !business.address;
  const steps = [
    ...(needsDetails
      ? [
          {
            to: "/settings/profile",
            icon: Store,
            title: t("start.details"),
            hint: t("start.detailsHint"),
          },
        ]
      : []),
    {
      to: "/items",
      icon: Package,
      title: t("start.items"),
      hint: t("start.itemsHint"),
    },
    ...(canBalances
      ? [
          {
            to: "/starting-balances",
            icon: Wallet,
            title: t("start.balances"),
            hint: t("start.balancesHint"),
          },
        ]
      : []),
    {
      to: "/pos",
      icon: ScanLine,
      title: t("start.sale"),
      hint: t("start.saleHint"),
    },
  ];
  return (
    <Card className="flex flex-col gap-4">
      <CardTitle>{t("start.title")}</CardTitle>
      <ol className={cn("grid grid-cols-1 gap-3", steps.length > 3 ? "md:grid-cols-2" : "md:grid-cols-3")}>
        {steps.map((s, i) => (
          <li key={s.to}>
            <Link to={s.to} className="flex h-full gap-3 rounded-lg border border-neutral-200 p-4 hover:border-accent-300">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-50 font-semibold text-accent-700">
                {i + 1}
              </span>
              <span className="flex flex-col gap-1">
                <span className="flex items-center gap-2 font-medium text-neutral-900">
                  <s.icon className="h-4 w-4" aria-hidden="true" />
                  {s.title}
                </span>
                <span className="text-caption text-neutral-500">{s.hint}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** A cashier: today's sales, their shift, and the way to the POS. No costs or profit. */
function CashierHome() {
  const { t } = useTranslation("home");
  const money = useMoney();
  const canShift = useCan("shifts.manage");
  const summary = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => window.api.getDashboardSummary(),
  });
  const shift = useQuery({
    queryKey: ["shifts", "current"],
    queryFn: () => window.api.getCurrentShift(),
    enabled: canShift,
  });
  return (
    <div className="flex flex-col gap-6">
      <Card className="overflow-hidden p-0">
        <StatStrip className={canShift ? "sm:grid-cols-2" : undefined}>
          <QueryView query={summary} loading={<SkeletonCard />}>
            {(data) => (
              <Stat label={t("cashier.todaySales")} value={money(data.todaySales)} size="lg" detail={t("cashier.todayHint")} />
            )}
          </QueryView>
          {canShift && (
            <QueryView query={shift} loading={<SkeletonCard />}>
              {({ shift: open, drawerBalance }) => (
                <Link to="/shift" className={STAT_CELL}>
                  <Stat
                    label={t("cashier.shift")}
                    value={open ? t("cashier.shiftOpen", { time: formatTimeLabel(open.openedAt) }) : t("cashier.noShift")}
                    detail={open ? t("cashier.drawer", { amount: money(drawerBalance) }) : t("cashier.goShift")}
                  />
                </Link>
              )}
            </QueryView>
          )}
        </StatStrip>
      </Card>
      <Attention />
    </div>
  );
}
