import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Routes, Route } from "react-router-dom";
import { applyDocumentDirection } from "./lib/i18n";
import { AppShell } from "./components/AppShell";
import { OnboardingWizard } from "./screens/OnboardingWizard";
import { SetupOwnerPinScreen } from "./screens/SetupOwnerPinScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { useSessionStore } from "./lib/session-store";
import { HomeScreen } from "./screens/HomeScreen";
import { PartiesScreen } from "./screens/PartiesScreen";
import { ItemsScreen } from "./screens/ItemsScreen";
import { ItemDetailScreen } from "./screens/ItemDetailScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { PosScreen } from "./screens/PosScreen";
import { PurchaseScreen } from "./screens/PurchaseScreen";
import { CashBankScreen } from "./screens/CashBankScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { ReportsLandingScreen } from "./screens/reports/ReportsLandingScreen";
import { SaleReportScreen } from "./screens/reports/SaleReportScreen";
import { DayBookScreen } from "./screens/reports/DayBookScreen";
import { CashFlowScreen } from "./screens/reports/CashFlowScreen";
import { PartyStatementScreen } from "./screens/reports/PartyStatementScreen";
import { StockSummaryScreen } from "./screens/reports/StockSummaryScreen";
import { BarcodeGeneratorScreen } from "./screens/BarcodeGeneratorScreen";
import { BulkImportScreen } from "./screens/BulkImportScreen";
import { BulkEditScreen } from "./screens/BulkEditScreen";

export function App() {
  const { i18n } = useTranslation();

  const { data: onboardingStatus, isLoading: onboardingLoading } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });

  // Keeps the app's own UI language in sync with the business's stored preference —
  // matters most right after onboarding completes and on every subsequent launch.
  React.useEffect(() => {
    if (!onboardingStatus) return;
    const language = onboardingStatus.business.language;
    i18n.changeLanguage(language);
    applyDocumentDirection(language);
  }, [onboardingStatus, i18n]);

  const { data: users, isLoading: usersLoading } = useQuery({
    queryKey: ["users"],
    queryFn: () => window.api.listUsers(),
    enabled: !!onboardingStatus,
  });

  const sessionUser = useSessionStore((s) => s.user);

  // Never flash the wrong screen while we don't yet know which one is correct.
  if (onboardingLoading || (onboardingStatus && usersLoading)) return null;

  if (!onboardingStatus) {
    return <OnboardingWizard />;
  }

  if (!users || users.length === 0) {
    return <SetupOwnerPinScreen />;
  }

  if (!sessionUser) {
    return <LoginScreen />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/parties" element={<PartiesScreen />} />
        <Route path="/items" element={<ItemsScreen />} />
        <Route path="/items/barcode" element={<BarcodeGeneratorScreen />} />
        <Route path="/items/bulk-import" element={<BulkImportScreen />} />
        <Route path="/items/bulk-edit" element={<BulkEditScreen />} />
        <Route path="/items/:itemId" element={<ItemDetailScreen />} />
        <Route path="/sales" element={<SaleScreen />} />
        <Route path="/pos" element={<PosScreen />} />
        <Route path="/purchases" element={<PurchaseScreen />} />
        <Route path="/cash-bank" element={<CashBankScreen />} />
        <Route path="/settings" element={<SettingsScreen />} />
        <Route path="/reports" element={<ReportsLandingScreen />} />
        <Route path="/reports/sale" element={<SaleReportScreen />} />
        <Route path="/reports/day-book" element={<DayBookScreen />} />
        <Route path="/reports/cash-flow" element={<CashFlowScreen />} />
        <Route path="/reports/party-statement" element={<PartyStatementScreen />} />
        <Route path="/reports/stock-summary" element={<StockSummaryScreen />} />
      </Routes>
    </AppShell>
  );
}
