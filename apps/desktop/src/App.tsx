import { useQuery } from "@tanstack/react-query";
import { Routes, Route } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { OnboardingWizard } from "./screens/OnboardingWizard";
import { HomeScreen } from "./screens/HomeScreen";
import { PartiesScreen } from "./screens/PartiesScreen";
import { ItemsScreen } from "./screens/ItemsScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { PurchaseScreen } from "./screens/PurchaseScreen";
import { CashBankScreen } from "./screens/CashBankScreen";
import { SettingsScreen } from "./screens/SettingsScreen";

export function App() {
  const { data: onboardingStatus, isLoading } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });

  // Never flash the empty-dashboard/wizard while we don't yet know which one is correct.
  if (isLoading) return null;

  if (!onboardingStatus) {
    return <OnboardingWizard />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/parties" element={<PartiesScreen />} />
        <Route path="/items" element={<ItemsScreen />} />
        <Route path="/sales" element={<SaleScreen />} />
        <Route path="/purchases" element={<PurchaseScreen />} />
        <Route path="/cash-bank" element={<CashBankScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
      </Routes>
    </AppShell>
  );
}
