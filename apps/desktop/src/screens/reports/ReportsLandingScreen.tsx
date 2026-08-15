import { Link } from "react-router-dom";
import { Receipt, BookOpen, Landmark, Users, Package, type LucideIcon } from "lucide-react";
import { Card } from "@business-suite/ui";

const REPORTS: { to: string; label: string; description: string; icon: LucideIcon }[] = [
  { to: "/reports/sale", label: "Sale Report", description: "Every sale in a date range, with totals.", icon: Receipt },
  { to: "/reports/day-book", label: "Day Book", description: "Sales and purchases together, day by day.", icon: BookOpen },
  { to: "/reports/cash-flow", label: "Cash Flow", description: "Cash/bank movements with a running balance.", icon: Landmark },
  { to: "/reports/party-statement", label: "Party Statement", description: "One customer or supplier's full khata.", icon: Users },
  { to: "/reports/stock-summary", label: "Stock Summary", description: "Current stock and stock value per item.", icon: Package },
];

export function ReportsLandingScreen() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">Reports</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {REPORTS.map((report) => (
          <Link key={report.to} to={report.to}>
            <Card className="flex h-full flex-col gap-2 hover:border-accent-300">
              <report.icon className="h-6 w-6 text-accent-600" aria-hidden="true" />
              <span className="text-headline text-neutral-900">{report.label}</span>
              <span className="text-body text-neutral-500">{report.description}</span>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
