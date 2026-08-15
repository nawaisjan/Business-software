import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Receipt, BookOpen, Landmark, Users, Package, type LucideIcon } from "lucide-react";
import { Card } from "@business-suite/ui";

const REPORTS: { to: string; labelKey: string; descriptionKey: string; icon: LucideIcon }[] = [
  { to: "/reports/sale", labelKey: "reports:sale.title", descriptionKey: "reports:landing.sale.description", icon: Receipt },
  { to: "/reports/day-book", labelKey: "reports:dayBook.title", descriptionKey: "reports:landing.dayBook.description", icon: BookOpen },
  { to: "/reports/cash-flow", labelKey: "reports:cashFlow.title", descriptionKey: "reports:landing.cashFlow.description", icon: Landmark },
  { to: "/reports/party-statement", labelKey: "reports:partyStatement.title", descriptionKey: "reports:landing.partyStatement.description", icon: Users },
  { to: "/reports/stock-summary", labelKey: "reports:stockSummary.title", descriptionKey: "reports:landing.stockSummary.description", icon: Package },
];

export function ReportsLandingScreen() {
  const { t } = useTranslation(["reports", "nav"]);

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">{t("nav:reports")}</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((report) => (
          <Link key={report.to} to={report.to}>
            <Card className="flex h-full flex-col gap-2 hover:border-accent-300">
              <report.icon className="h-6 w-6 text-accent-600" aria-hidden="true" />
              <span className="text-headline text-neutral-900">{t(report.labelKey)}</span>
              <span className="text-body text-neutral-500">{t(report.descriptionKey)}</span>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
