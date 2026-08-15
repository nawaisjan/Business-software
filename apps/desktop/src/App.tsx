import { Routes, Route } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { HomeScreen } from "./screens/HomeScreen";
import { PartiesScreen } from "./screens/PartiesScreen";
import { ItemsScreen } from "./screens/ItemsScreen";
import { SaleScreen } from "./screens/SaleScreen";
import { CashBankScreen } from "./screens/CashBankScreen";

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/parties" element={<PartiesScreen />} />
        <Route path="/items" element={<ItemsScreen />} />
        <Route path="/sales" element={<SaleScreen />} />
        <Route path="/cash-bank" element={<CashBankScreen />} />
      </Routes>
    </AppShell>
  );
}
