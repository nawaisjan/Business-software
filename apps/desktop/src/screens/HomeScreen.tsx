import { useQuery } from "@tanstack/react-query";
import { TrendingUp, HandCoins, Landmark, Wallet } from "lucide-react";
import { MetricCard } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";

export function HomeScreen() {
  const { data, isLoading } = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => window.api.getDashboardSummary(),
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-display text-neutral-900">Home</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Today's Sale"
          value={isLoading ? "…" : formatMoney(data?.todaySales ?? 0)}
          icon={TrendingUp}
        />
        <MetricCard
          label="Total Receivable"
          value={isLoading ? "…" : formatMoney(data?.totalReceivable ?? 0)}
          icon={HandCoins}
          tone="positive"
        />
        <MetricCard
          label="Total Payable"
          value={isLoading ? "…" : formatMoney(data?.totalPayable ?? 0)}
          icon={Landmark}
          tone="negative"
        />
        <MetricCard
          label="Cash In Hand"
          value={isLoading ? "…" : formatMoney(data?.cashInHand ?? 0)}
          icon={Wallet}
        />
      </div>
    </div>
  );
}
