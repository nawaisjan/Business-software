import * as React from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Receipt,
  BookOpen,
  Landmark,
  Users,
  Package,
  Hourglass,
  BarChart3,
  TrendingUp,
  PackageX,
  Scale,
  ArrowLeftRight,
  CircleDollarSign,
  Percent,
  List,
  Wallet,
  Coins,
  UserRound,
  Truck,
  Tag,
  Undo2,
  ArrowDownUp,
  HandCoins,
  PiggyBank,
  BookText,
  Notebook,
  ListTree,
  ChevronRight,
  ShoppingBag,
  type LucideIcon,
} from "lucide-react";
import { hasPermission, type Permission } from "@business-suite/core/client";
import { EmptyState, cn, useMediaQuery } from "@business-suite/ui";
import { useSessionStore } from "../../lib/session-store";
import { PageHeader } from "../../components/PageHeader";
import { SearchBox } from "../../components/ListToolbar";

type ReportLink = {
  to: string;
  labelKey: string;
  descriptionKey: string;
  icon: LucideIcon;
  permission?: Permission;
  /** Shown only while the shop charges sales tax (Settings → Sales tax). */
  salesTax?: boolean;
  /** Shown only while the accountant tools are on (Settings → Books). */
  accountant?: boolean;
};

/** The three main statements from the books (plans/research/accounting.md step 5). */
const BUSINESS_REPORTS: ReportLink[] = [
  {
    to: "/reports/money-you-made",
    labelKey: "books:pl.title",
    descriptionKey: "books:landing.pl",
    icon: CircleDollarSign,
    permission: "costs.view",
  },
  {
    to: "/reports/own-and-owe",
    labelKey: "books:bs.title",
    descriptionKey: "books:landing.bs",
    icon: Scale,
    permission: "costs.view",
  },
  {
    to: "/reports/cash-in-out",
    labelKey: "books:cf.title",
    descriptionKey: "books:landing.cf",
    icon: ArrowLeftRight,
    permission: "costs.view",
  },
  {
    to: "/reports/sales-tax",
    labelKey: "salesTax:title",
    descriptionKey: "books:landing.salesTax",
    icon: Percent,
    permission: "costs.view",
    salesTax: true,
  },
];

const REPORTS: ReportLink[] = [
  {
    to: "/reports/analytics",
    labelKey: "reports:analytics.title",
    descriptionKey: "reports:landing.analytics.description",
    icon: BarChart3,
  },
  {
    to: "/reports/profit",
    labelKey: "reports:profit.title",
    descriptionKey: "reports:landing.profit.description",
    icon: TrendingUp,
    permission: "costs.view",
  },
  {
    to: "/items/reorder",
    labelKey: "reports:reorder.title",
    descriptionKey: "reports:landing.reorder.description",
    icon: PackageX,
  },
  {
    to: "/sales",
    labelKey: "reports:sale.title",
    descriptionKey: "reports:landing.sale.description",
    icon: Receipt,
  },
  {
    to: "/reports/day-book",
    labelKey: "reports:dayBook.title",
    descriptionKey: "reports:landing.dayBook.description",
    icon: BookOpen,
  },
  {
    to: "/reports/cash-flow",
    labelKey: "reports:cashFlow.title",
    descriptionKey: "reports:landing.cashFlow.description",
    icon: Landmark,
  },
  {
    to: "/reports/party-statement",
    labelKey: "reports:partyStatement.title",
    descriptionKey: "reports:landing.partyStatement.description",
    icon: Users,
  },
  {
    to: "/reports/ageing",
    labelKey: "reports:ageing.title",
    descriptionKey: "reports:landing.ageing.description",
    icon: Hourglass,
  },
  {
    to: "/reports/party-items",
    labelKey: "reports:partyItems.title",
    descriptionKey: "reports:partyItems.description",
    icon: ShoppingBag,
  },
  {
    to: "/reports/stock-summary",
    labelKey: "reports:stockSummary.title",
    descriptionKey: "reports:landing.stockSummary.description",
    icon: Package,
  },
];

/** Breakdowns from the books (plans/research/accounting.md step 6b). */
const BREAKDOWN_REPORTS: ReportLink[] = [
  {
    to: "/reports/all-transactions",
    labelKey: "moreReports:transactions.title",
    descriptionKey: "moreReports:transactions.description",
    icon: List,
    permission: "costs.view",
  },
  {
    to: "/reports/expenses-by-category",
    labelKey: "moreReports:expenses.title",
    descriptionKey: "moreReports:expenses.description",
    icon: Wallet,
    permission: "costs.view",
  },
  {
    to: "/reports/other-income",
    labelKey: "moreReports:otherIncome.title",
    descriptionKey: "moreReports:otherIncome.description",
    icon: Coins,
    permission: "costs.view",
  },
  {
    to: "/reports/sales-by-customer",
    labelKey: "moreReports:customers.title",
    descriptionKey: "moreReports:customers.description",
    icon: UserRound,
    permission: "costs.view",
  },
  {
    to: "/reports/purchases-by-supplier",
    labelKey: "moreReports:suppliers.title",
    descriptionKey: "moreReports:suppliers.description",
    icon: Truck,
    permission: "costs.view",
  },
  {
    to: "/reports/discounts",
    labelKey: "moreReports:discounts.title",
    descriptionKey: "moreReports:discounts.description",
    icon: Tag,
    permission: "costs.view",
  },
  {
    to: "/reports/voids-and-returns",
    labelKey: "moreReports:voids.title",
    descriptionKey: "moreReports:voids.description",
    icon: Undo2,
    permission: "reports.view",
  },
  {
    to: "/reports/stock-movement",
    labelKey: "moreReports:stock.title",
    descriptionKey: "moreReports:stock.description",
    icon: ArrowDownUp,
    permission: "costs.view",
  },
  {
    to: "/reports/loans",
    labelKey: "moreReports:loans.title",
    descriptionKey: "moreReports:loans.description",
    icon: HandCoins,
    permission: "costs.view",
  },
  {
    to: "/reports/owners-money",
    labelKey: "moreReports:owner.title",
    descriptionKey: "moreReports:owner.description",
    icon: PiggyBank,
    permission: "costs.view",
  },
];

/** The accountant's books (plans/research/accounting.md step 7), behind the owner's switch. */
const ACCOUNTANT_REPORTS: ReportLink[] = [
  {
    to: "/reports/trial-balance",
    labelKey: "accountant:trialBalance.title",
    descriptionKey: "accountant:trialBalance.description",
    icon: Scale,
  },
  {
    to: "/reports/general-ledger",
    labelKey: "accountant:ledger.title",
    descriptionKey: "accountant:ledger.description",
    icon: BookText,
  },
  {
    to: "/reports/journal",
    labelKey: "accountant:journal.title",
    descriptionKey: "accountant:journal.description",
    icon: Notebook,
  },
  {
    to: "/reports/chart-of-accounts",
    labelKey: "accountant:chart.title",
    descriptionKey: "accountant:chart.description",
    icon: ListTree,
  },
].map((r) => ({
  ...r,
  permission: "accounting.manage" as const,
  accountant: true,
}));

/** The list's groups (plans/research/reports.md): what the report is about, as Vyapar and QuickBooks group them. */
const GROUPS: { id: string; labelKey: string; reports: string[] }[] = [
  {
    id: "money",
    labelKey: "reports:groups.money",
    reports: [
      "/reports/money-you-made",
      "/reports/own-and-owe",
      "/reports/cash-in-out",
      "/reports/sales-tax",
      "/reports/all-transactions",
    ],
  },
  {
    id: "sales",
    labelKey: "reports:groups.sales",
    reports: [
      "/sales",
      "/reports/analytics",
      "/reports/profit",
      "/reports/sales-by-customer",
      "/reports/party-items",
      "/reports/discounts",
      "/reports/voids-and-returns",
    ],
  },
  {
    id: "parties",
    labelKey: "reports:groups.parties",
    reports: ["/reports/party-statement", "/reports/ageing", "/reports/purchases-by-supplier"],
  },
  {
    id: "stock",
    labelKey: "reports:groups.stock",
    reports: ["/reports/stock-summary", "/reports/stock-movement", "/items/reorder"],
  },
  {
    id: "cash",
    labelKey: "reports:groups.cash",
    reports: [
      "/reports/day-book",
      "/reports/cash-flow",
      "/reports/expenses-by-category",
      "/reports/other-income",
      "/reports/loans",
      "/reports/owners-money",
    ],
  },
  { id: "accountant", labelKey: "accountant:group", reports: ACCOUNTANT_REPORTS.map((r) => r.to) },
];
const BY_PATH = new Map([...BUSINESS_REPORTS, ...REPORTS, ...BREAKDOWN_REPORTS, ...ACCOUNTANT_REPORTS].map((r) => [r.to, r]));

/** Wide enough for the list beside a report's table; narrower screens open each report as a page. */
const SIDE_BY_SIDE = "(min-width: 1024px)";

/** The groups this person may see, with what they typed in the search box. */
function useReportGroups(search: string) {
  const { t } = useTranslation(["reports", "nav", "books", "salesTax", "moreReports", "accountant"]);
  const role = useSessionStore((s) => s.user?.role);
  const { data: status } = useQuery({ queryKey: ["onboarding-status"], queryFn: () => window.api.getOnboardingStatus() });
  const salesTax = status?.business?.salesTaxEnabled ?? false;
  const accountantTools = status?.business?.accountantTools ?? false;
  const words = search.trim().toLowerCase();
  return GROUPS.map((g) => ({
    id: g.id,
    label: t(g.labelKey),
    reports: g.reports
      .map((to) => BY_PATH.get(to)!)
      .filter(
        (r) =>
          (!r.permission || hasPermission(role, r.permission)) &&
          (!r.salesTax || salesTax) &&
          (!r.accountant || accountantTools) &&
          (!words || `${t(r.labelKey)} ${t(r.descriptionKey)}`.toLowerCase().includes(words)),
      )
      .map((r) => ({ ...r, label: t(r.labelKey), description: t(r.descriptionKey) })),
  })).filter((g) => g.reports.length > 0);
}

/** The grouped list of reports with a search box: beside the report on wide screens, a page of its own on phones. */
function ReportsList({ beside }: { beside?: boolean }) {
  const { t } = useTranslation(["reports", "nav"]);
  const [search, setSearch] = React.useState("");
  const groups = useReportGroups(search);
  const { pathname } = useLocation();
  return (
    <nav aria-label={t("nav:reports")} className="flex flex-col gap-4">
      <SearchBox value={search} placeholder={t("reports:findReport")} onSearch={setSearch} />
      {groups.length === 0 && (
        <EmptyState compact icon={List} title={t("reports:noReportFound")} description={t("reports:noReportFoundHint")} />
      )}
      {groups.map((group) => (
        <div key={group.id} className="flex flex-col gap-0.5">
          <p className="px-3 pb-1 text-micro font-semibold uppercase tracking-wide text-neutral-500 max-lg:px-1 max-lg:pb-2">
            {group.label}
          </p>
          {/* Narrow screens: each group a card of rows, as on Settings and More. */}
          <div
            className={cn(
              !beside &&
                "flex flex-col divide-y divide-neutral-100 overflow-hidden rounded-2xl border border-neutral-200 bg-white",
              beside && "contents",
            )}
          >
            {group.reports.map((r) => {
              const current = pathname === r.to || pathname.startsWith(`${r.to}/`);
              return beside ? (
                <Link
                  key={r.to}
                  to={r.to}
                  aria-current={current ? "page" : undefined}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-body text-neutral-700 hover:bg-neutral-100 hover:text-neutral-900",
                    current && "bg-white font-medium text-neutral-900 shadow-sm ring-1 ring-neutral-200 hover:bg-white",
                  )}
                >
                  {r.label}
                </Link>
              ) : (
                <Link key={r.to} to={r.to} className="flex min-h-14 items-center gap-3 px-4 py-3 hover:bg-neutral-50">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-50 text-accent-700">
                    <r.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-body text-neutral-900">{r.label}</span>
                    <span className="text-caption text-neutral-500">{r.description}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-neutral-400 rtl:rotate-180" aria-hidden="true" />
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

/**
 * Every /reports page (plans/research/reports.md): on wide screens the grouped list stays on the
 * left and the report opens beside it (no back arrow needed); narrower screens show the report alone.
 */
export function ReportsLayout() {
  const beside = useMediaQuery(SIDE_BY_SIDE);
  if (!beside) return <Outlet />;
  return (
    <div className="flex items-start gap-6">
      <aside className="sticky top-0 max-h-[calc(100dvh-3rem)] w-64 shrink-0 overflow-y-auto pb-6 [scrollbar-width:thin]">
        <ReportsList beside />
      </aside>
      <div className="min-w-0 flex-1 [&_[data-page-back]]:hidden">
        <Outlet />
      </div>
    </div>
  );
}

/** /reports itself: the list as a page; on wide screens straight to the first report, the list beside it. */
export function ReportsLandingScreen() {
  const { t } = useTranslation("nav");
  const beside = useMediaQuery(SIDE_BY_SIDE);
  const first = useReportGroups("")[0]?.reports[0];
  if (beside && first) return <Navigate to={first.to} replace />;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <PageHeader title={t("reports")} />
      <ReportsList />
    </div>
  );
}
