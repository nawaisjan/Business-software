import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Routes, Route, Navigate } from "react-router-dom";
import { applyDocumentDirection } from "./lib/i18n";
import { AppShell } from "./components/AppShell";
import { AppErrorBoundary } from "./components/AppErrorBoundary";
import { OnboardingWizard } from "./screens/onboarding/OnboardingWizard";
import { SetupOwnerPinScreen } from "./screens/SetupOwnerPinScreen";
import { LoginScreen } from "./screens/LoginScreen";
import { useSessionStore } from "./lib/session-store";
import { useHost } from "./lib/host";
import { AccountScreen } from "./screens/account/AccountScreen";
import { ShopPausedScreen } from "./screens/account/ShopPausedScreen";
import { hasPermission, type Permission } from "@business-suite/core/client";
import { HomeScreen } from "./screens/HomeScreen";
import { MoreScreen } from "./screens/MoreScreen";
import { PartiesRedirect, PartiesScreen } from "./screens/PartiesScreen";
import { ItemsScreen } from "./screens/ItemsScreen";
import { StockScreen } from "./screens/StockScreen";
import { TransfersScreen } from "./screens/transfers/TransfersScreen";
import { NewTransferScreen } from "./screens/transfers/NewTransferScreen";
import { ItemDetailScreen } from "./screens/ItemDetailScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { GalleryScreen } from "./screens/dev/GalleryScreen";
import { PosScreen } from "./screens/PosScreen";
import { PurchaseScreen } from "./screens/PurchaseScreen";
import { CashBankScreen } from "./screens/CashBankScreen";
import { StartingBalancesScreen } from "./screens/StartingBalancesScreen";
import { ProfitLossScreen } from "./screens/reports/books/ProfitLossScreen";
import { BalanceSheetScreen } from "./screens/reports/books/BalanceSheetScreen";
import { CashFlowStatementScreen } from "./screens/reports/books/CashFlowStatementScreen";
import { SalesTaxScreen } from "./screens/reports/books/SalesTaxScreen";
import { FbrBillsScreen } from "./screens/reports/FbrBillsScreen";
import {
  AllTransactionsScreen,
  CategoryScreen,
  DiscountsScreen,
  MovementsScreen,
  PartyTotalsScreen,
  StockMovementScreen,
  VoidsAndReturnsScreen,
} from "./screens/reports/books/BreakdownScreens";
import {
  ChartOfAccountsScreen,
  GeneralLedgerScreen,
  JournalScreen,
  TrialBalanceScreen,
} from "./screens/reports/books/AccountantScreens";
import { ExpensesScreen } from "./screens/ExpensesScreen";
import { AgeingScreen } from "./screens/reports/AgeingScreen";
import { SalesAnalyticsScreen } from "./screens/reports/SalesAnalyticsScreen";
import { ProfitScreen } from "./screens/reports/ProfitScreen";
import { PartyItemsScreen } from "./screens/reports/PartyItemsScreen";
import { ReorderScreen } from "./screens/reports/ReorderScreen";
import { ShiftScreen } from "./screens/ShiftScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { ReportsLandingScreen } from "./screens/reports/ReportsLandingScreen";
import { SalesScreen } from "./screens/sales/SalesScreen";
import { PurchasesScreen } from "./screens/purchases/PurchasesScreen";
import { DayBookScreen } from "./screens/reports/DayBookScreen";
import { AccountStatementScreen } from "./screens/cash-bank/AccountStatementScreen";
import { PartyStatementScreen } from "./screens/reports/PartyStatementScreen";
import { StatementScreen } from "./screens/parties/StatementScreen";
import { ChequesScreen } from "./screens/ChequesScreen";
import { StockSummaryScreen } from "./screens/reports/StockSummaryScreen";
import { ExpiryScreen } from "./screens/reports/ExpiryScreen";
import { BarcodeGeneratorScreen } from "./screens/BarcodeGeneratorScreen";
import { BulkImportScreen } from "./screens/BulkImportScreen";
import { PartiesImportScreen } from "./screens/PartiesImportScreen";
import { BulkEditScreen } from "./screens/BulkEditScreen";
import { RatesScreen } from "./screens/RatesScreen";
import { ReturnsScreen } from "./screens/returns/ReturnsScreen";
import { PurchaseReturnsScreen } from "./screens/returns/PurchaseReturnsScreen";
import { ConnectComputerScreen } from "./screens/ConnectComputerScreen";
import { ErrorState } from "@business-suite/ui";
import { ipcErrorMessage } from "./lib/errors";

/**
 * Pages a role may not use redirect to Home, even when opened by address. The backend
 * refuses the actions anyway (main-process permission checks); this keeps the UI honest.
 */
function RequirePermission({ permission, children }: { permission: Permission; children: React.ReactElement }) {
  const role = useSessionStore((s) => s.user?.role);
  return hasPermission(role, permission) ? children : <Navigate to="/" replace />;
}

export function App({ devTools = false }: { devTools?: boolean }) {
  const { t, i18n } = useTranslation();
  const host = useHost();
  // Web: a browser that isn't signed in to a shop has nothing to ask the server yet.
  const accountStatus = host.account?.status ?? "signedIn";

  const {
    data: onboardingStatus,
    isLoading: onboardingLoading,
    isError: onboardingFailed,
    isFetching: onboardingFetching,
    error: onboardingError,
    refetch: refetchOnboarding,
  } = useQuery({
    queryKey: ["onboarding-status"],
    // A shop being created in this browser doesn't exist yet: the setup wizard opens.
    queryFn: () => (accountStatus === "signingUp" ? null : window.api.getOnboardingStatus()),
    enabled: accountStatus === "signedIn" || accountStatus === "signingUp",
  });

  // Keeps the app's own UI language in sync with the business's stored preference —
  // matters most right after onboarding completes and on every subsequent launch.
  React.useEffect(() => {
    if (!onboardingStatus) return;
    const language = onboardingStatus.business.language;
    i18n.changeLanguage(language);
    applyDocumentDirection(language);
  }, [onboardingStatus, i18n]);

  const {
    data: users,
    isLoading: usersLoading,
    isError: usersFailed,
    isFetching: usersFetching,
    error: usersError,
    refetch: refetchUsers,
  } = useQuery({
    queryKey: ["users"],
    queryFn: () => window.api.listUsers(),
    enabled: !!onboardingStatus && accountStatus !== "paused",
  });

  const sessionUser = useSessionStore((s) => s.user);
  const sessionEnded = useSessionStore((s) => s.sessionEnded);
  React.useEffect(() => host.onSessionEnded?.(sessionEnded), [host, sessionEnded]);

  if (host.account && accountStatus === "signedOut") return <AccountScreen account={host.account} />;
  if (host.account && accountStatus === "paused") return <ShopPausedScreen account={host.account} />;

  // Never flash the wrong screen while we don't yet know which one is correct.
  if (onboardingLoading || (onboardingStatus && usersLoading)) return null;

  // A failed startup query must never be mistaken for "no business yet" (which would open
  // the onboarding wizard on top of existing data) or "no staff yet". Show the error instead.
  if (onboardingFailed || usersFailed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-neutral-50 p-6">
        <ErrorState
          title={t("common:startupErrorTitle")}
          description={t("common:startupErrorDescription")}
          onRetry={() => void (onboardingFailed ? refetchOnboarding() : refetchUsers())}
          retryLabel={t("common:tryAgain")}
          isRetrying={onboardingFailed ? onboardingFetching : usersFetching}
          details={ipcErrorMessage(onboardingError ?? usersError)}
          detailsLabel={t("common:feedback.technicalDetails")}
        />
      </div>
    );
  }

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
      <AppErrorBoundary>
        <Routes>
          <Route path="/" element={<HomeScreen />} />
          <Route path="/more" element={<MoreScreen />} />
          <Route
            path="/customers"
            element={
              <RequirePermission permission="parties.view">
                <PartiesScreen key="customer" page="customer" />
              </RequirePermission>
            }
          />
          <Route
            path="/suppliers"
            element={
              <RequirePermission permission="parties.view">
                <PartiesScreen key="supplier" page="supplier" />
              </RequirePermission>
            }
          />
          <Route
            path="/parties"
            element={
              <RequirePermission permission="parties.view">
                <PartiesRedirect />
              </RequirePermission>
            }
          />
          <Route
            path="/items"
            element={
              <RequirePermission permission="items.view">
                <ItemsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/stock"
            element={
              <RequirePermission permission="items.view">
                <StockScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/transfers"
            element={
              <RequirePermission permission="items.view">
                <TransfersScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/transfers/new"
            element={
              <RequirePermission permission="inventory.adjust">
                <NewTransferScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/reorder"
            element={
              <RequirePermission permission="reports.view">
                <ReorderScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/barcode"
            element={
              <RequirePermission permission="items.manage">
                <BarcodeGeneratorScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/parties/import"
            element={
              <RequirePermission permission="parties.manage">
                <PartiesImportScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/parties/:partyId/statement"
            element={
              <RequirePermission permission="parties.view">
                <StatementScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/parties/cheques"
            element={
              <RequirePermission permission="parties.view">
                <ChequesScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/bulk-import"
            element={
              <RequirePermission permission="items.manage">
                <BulkImportScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/rates"
            element={
              <RequirePermission permission="items.manage">
                <RatesScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/bulk-edit"
            element={
              <RequirePermission permission="items.manage">
                <BulkEditScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/items/:itemId"
            element={
              <RequirePermission permission="items.view">
                <ItemDetailScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/sales"
            element={
              <RequirePermission permission="sales.create">
                <SalesScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/sales/new"
            element={
              <RequirePermission permission="sales.create">
                <SaleScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/pos"
            element={
              <RequirePermission permission="sales.create">
                <PosScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/returns"
            element={
              <RequirePermission permission="sales.return">
                <ReturnsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/purchase-returns"
            element={
              <RequirePermission permission="purchases.create">
                <PurchaseReturnsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/purchases"
            element={
              <RequirePermission permission="purchases.view">
                <PurchasesScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/purchases/new"
            element={
              <RequirePermission permission="purchases.create">
                <PurchaseScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/expenses"
            element={
              <RequirePermission permission="expenses.create">
                <ExpensesScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/shift"
            element={
              <RequirePermission permission="shifts.manage">
                <ShiftScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/starting-balances"
            element={
              <RequirePermission permission="accounting.manage">
                <StartingBalancesScreen />
              </RequirePermission>
            }
          />
          {(["cash", "bank", "loans"] as const).map((tab) => (
            <Route
              key={tab}
              path={tab === "cash" ? "/cash-bank" : `/cash-bank/${tab}`}
              element={
                <RequirePermission permission="accounts.manage">
                  {/* Keyed: each tab starts with its own filters. */}
                  <CashBankScreen key={tab} tab={tab} />
                </RequirePermission>
              }
            />
          ))}
          <Route
            path="/cash-bank/:accountId"
            element={
              <RequirePermission permission="reports.view">
                <AccountStatementScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/connect/:linkId"
            element={
              <RequirePermission permission="users.manage">
                <ConnectComputerScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/settings"
            element={
              <RequirePermission permission="settings.manage">
                <SettingsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/settings/:section"
            element={
              <RequirePermission permission="settings.manage">
                <SettingsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports"
            element={
              <RequirePermission permission="reports.view">
                <ReportsLandingScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/day-book"
            element={
              <RequirePermission permission="reports.view">
                <DayBookScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/cash-flow"
            element={
              <RequirePermission permission="reports.view">
                <AccountStatementScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/party-statement"
            element={
              <RequirePermission permission="reports.view">
                <PartyStatementScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/party-items"
            element={
              <RequirePermission permission="reports.view">
                <PartyItemsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/analytics"
            element={
              <RequirePermission permission="reports.view">
                <SalesAnalyticsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/money-you-made"
            element={
              <RequirePermission permission="costs.view">
                <ProfitLossScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/own-and-owe"
            element={
              <RequirePermission permission="costs.view">
                <BalanceSheetScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/cash-in-out"
            element={
              <RequirePermission permission="costs.view">
                <CashFlowStatementScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/fbr-bills"
            element={
              <RequirePermission permission="reports.view">
                <FbrBillsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/sales-tax"
            element={
              <RequirePermission permission="costs.view">
                <SalesTaxScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/all-transactions"
            element={
              <RequirePermission permission="costs.view">
                <AllTransactionsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/expenses-by-category"
            element={
              <RequirePermission permission="costs.view">
                <CategoryScreen which="expenses" />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/other-income"
            element={
              <RequirePermission permission="costs.view">
                <CategoryScreen which="otherIncome" />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/sales-by-customer"
            element={
              <RequirePermission permission="costs.view">
                <PartyTotalsScreen side="customers" />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/purchases-by-supplier"
            element={
              <RequirePermission permission="costs.view">
                <PartyTotalsScreen side="suppliers" />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/discounts"
            element={
              <RequirePermission permission="costs.view">
                <DiscountsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/voids-and-returns"
            element={
              <RequirePermission permission="reports.view">
                <VoidsAndReturnsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/trial-balance"
            element={
              <RequirePermission permission="accounting.manage">
                <TrialBalanceScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/general-ledger"
            element={
              <RequirePermission permission="accounting.manage">
                <GeneralLedgerScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/journal"
            element={
              <RequirePermission permission="accounting.manage">
                <JournalScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/chart-of-accounts"
            element={
              <RequirePermission permission="accounting.manage">
                <ChartOfAccountsScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/stock-movement"
            element={
              <RequirePermission permission="costs.view">
                <StockMovementScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/loans"
            element={
              <RequirePermission permission="costs.view">
                <MovementsScreen group="loans" />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/owners-money"
            element={
              <RequirePermission permission="costs.view">
                <MovementsScreen group="owner" />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/profit"
            element={
              <RequirePermission permission="costs.view">
                <ProfitScreen />
              </RequirePermission>
            }
          />
          <Route path="/reports/reorder" element={<Navigate to="/items/reorder" replace />} />
          <Route
            path="/reports/ageing"
            element={
              <RequirePermission permission="reports.view">
                <AgeingScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/stock-summary"
            element={
              <RequirePermission permission="reports.view">
                <StockSummaryScreen />
              </RequirePermission>
            }
          />
          <Route
            path="/reports/expiry"
            element={
              <RequirePermission permission="reports.view">
                <ExpiryScreen />
              </RequirePermission>
            }
          />
          {/* Unknown address (old bookmark, typo) → Home instead of a blank page. */}
          {devTools && <Route path="/dev/gallery" element={<GalleryScreen />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppErrorBoundary>
    </AppShell>
  );
}
