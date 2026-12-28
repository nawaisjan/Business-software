import * as React from "react";
import { Link } from "react-router-dom";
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
  CalendarClock,
  Scale,
  ArrowLeftRight,
  CircleDollarSign,
  Percent,
  ReceiptText,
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
  ShoppingBag,
  Search,
  type LucideIcon,
} from "lucide-react";
import { hasPermission, type Permission } from "@business-suite/core/client";
import { useSessionStore } from "../../lib/session-store";
import { EmptyState, STAT_CELL, StatCard, cn } from "@business-suite/ui";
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
  /** Shown only while the shop is on FBR (Settings → FBR). */
  fbr?: boolean;
  /** Shown only while the shop tracks batch and expiry (Settings → Items). */
  batches?: boolean;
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
  {
    to: "/reports/fbr-bills",
    labelKey: "sales:fbr.bills.title",
    descriptionKey: "sales:fbr.bills.landing",
    icon: ReceiptText,
    permission: "reports.view",
    fbr: true,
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
    to: "/reports/party-items",
    labelKey: "reports:partyItems.title",
    descriptionKey: "reports:partyItems.description",
    icon: ShoppingBag,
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
    to: "/reports/stock-summary",
    labelKey: "reports:stockSummary.title",
    descriptionKey: "reports:landing.stockSummary.description",
    icon: Package,
  },
  {
    to: "/reports/expiry",
    labelKey: "reports:expiry.title",
    descriptionKey: "reports:landing.expiry.description",
    icon: CalendarClock,
    batches: true,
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

export function ReportsLandingScreen() {
  const { t } = useTranslation(["reports", "nav", "books", "salesTax", "moreReports", "accountant", "sales"]);
  const role = useSessionStore((s) => s.user?.role);
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const salesTax = status?.business?.salesTaxEnabled ?? false;
  const accountantTools = status?.business?.accountantTools ?? false;
  const fbrOn = (status?.business?.fbrMode ?? "off") !== "off";
  const batchesOn = status?.business?.trackBatches ?? false;
  const [search, setSearch] = React.useState("");
  // Every word typed must be in the report's name or description.
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const allowed = (list: ReportLink[]) =>
    list.filter(
      (r) =>
        (!r.permission || hasPermission(role, r.permission)) &&
        (!r.salesTax || salesTax) &&
        (!r.accountant || accountantTools) &&
        (!r.fbr || fbrOn) &&
        (!r.batches || batchesOn) &&
        words.every((w) => `${t(r.labelKey)} ${t(r.descriptionKey)}`.toLowerCase().includes(w)),
    );
  const business = allowed(BUSINESS_REPORTS);
  const breakdowns = allowed(BREAKDOWN_REPORTS);
  const accountant = allowed(ACCOUNTANT_REPORTS);
  const more = allowed(REPORTS);
  // "More reports" needs its heading whenever a group is shown above it.
  const moreTitled = business.length + breakdowns.length + accountant.length > 0;
  // One card per group: each report a row (icon, name, what it answers), hairlines between.
  const grid = (list: ReportLink[]) => (
    <StatCard className="sm:grid-cols-2 lg:grid-cols-3">
      {list.map((report) => (
        <Link key={report.to} to={report.to} className={cn(STAT_CELL, "flex-row gap-3 p-4 sm:p-5")}>
          <report.icon className="mt-0.5 h-5 w-5 shrink-0 text-neutral-400" aria-hidden="true" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-body font-medium text-neutral-900">{t(report.labelKey)}</span>
            <span className="text-caption text-neutral-500">{t(report.descriptionKey)}</span>
          </span>
        </Link>
      ))}
    </StatCard>
  );

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={t("nav:reports")}
        search={<SearchBox value={search} placeholder={t("reports:findReport")} onSearch={setSearch} />}
      />
      {business.length + breakdowns.length + accountant.length + more.length === 0 && (
        <EmptyState icon={Search} title={t("reports:noReportFound")} description={t("reports:noReportFoundHint")} />
      )}
      {business.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="reports-business">
          <h2 id="reports-business" className="text-body font-semibold text-neutral-900">
            {t("books:group.title")}
          </h2>
          {grid(business)}
        </section>
      )}
      {breakdowns.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="reports-breakdowns">
          <h2 id="reports-breakdowns" className="text-body font-semibold text-neutral-900">
            {t("moreReports:group")}
          </h2>
          {grid(breakdowns)}
        </section>
      )}
      {accountant.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby="reports-accountant">
          <h2 id="reports-accountant" className="text-body font-semibold text-neutral-900">
            {t("accountant:group")}
          </h2>
          {grid(accountant)}
        </section>
      )}
      {more.length > 0 && (
        <section className="flex flex-col gap-3" aria-labelledby={moreTitled ? "reports-more" : undefined}>
          {moreTitled && (
            <h2 id="reports-more" className="text-body font-semibold text-neutral-900">
              {t("books:group.more")}
            </h2>
          )}
          {grid(more)}
        </section>
      )}
    </div>
  );
}
