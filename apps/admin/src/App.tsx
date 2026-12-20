import { Navigate, Route, Routes } from "react-router-dom";
import { ErrorState } from "@business-suite/ui";
import { Layout } from "./components/Layout";
import { errorText, useCall } from "./lib/api";
import { AdminProvider, useMay } from "./lib/session";
import { ActivityPage } from "./pages/ActivityPage";
import { ComputersPage } from "./pages/ComputersPage";
import { EnrolPage, JoinPage } from "./pages/EnrolPage";
import { HomePage } from "./pages/HomePage";
import { PaymentsPage } from "./pages/PaymentsPage";
import { PinHelpPage } from "./pages/PinHelpPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ShopPage } from "./pages/shop/ShopPage";
import { ShopsPage } from "./pages/ShopsPage";
import { SignInPage } from "./pages/SignInPage";
import { TeamPage } from "./pages/TeamPage";

export function App() {
  return (
    <Routes>
      {/* A team member's one-time link: it opens whether or not someone is signed in here. */}
      <Route path="/join/:link" element={<JoinPage />} />
      <Route path="*" element={<Panel />} />
    </Routes>
  );
}

function Panel() {
  const session = useCall("session", {});
  // Never flash the sign-in page while we don't know yet.
  if (session.isPending) return null;
  if (!session.data)
    return (
      <ErrorState
        className="min-h-screen justify-center"
        title="Couldn't open the panel"
        description={errorText(session.error)}
        onRetry={() => void session.refetch()}
        isRetrying={session.isFetching}
      />
    );
  if (session.data.state === "setup") return <EnrolPage />;
  if (session.data.state === "signedOut") return <SignInPage />;
  return (
    <AdminProvider value={session.data.user}>
      <Layout>
        <Pages />
      </Layout>
    </AdminProvider>
  );
}

function Pages() {
  const seesTeam = useMay("teamList");
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/shops" element={<ShopsPage />} />
      <Route path="/shops/:shopId" element={<ShopPage />} />
      <Route path="/payments" element={<PaymentsPage />} />
      <Route path="/computers" element={<ComputersPage />} />
      <Route path="/pin-help" element={<PinHelpPage />} />
      <Route path="/activity" element={<ActivityPage />} />
      {seesTeam && <Route path="/team" element={<TeamPage />} />}
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
