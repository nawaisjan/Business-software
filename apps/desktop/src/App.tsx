import { Routes, Route } from "react-router-dom";
import { Receipt, Wallet } from "lucide-react";
import { AppShell } from "./components/AppShell";
import { HomeScreen } from "./screens/HomeScreen";
import { PartiesScreen } from "./screens/PartiesScreen";
import { ItemsScreen } from "./screens/ItemsScreen";
import { ComingSoonScreen } from "./screens/ComingSoonScreen";

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<HomeScreen />} />
        <Route path="/parties" element={<PartiesScreen />} />
        <Route path="/items" element={<ItemsScreen />} />
        <Route path="/sales" element={<ComingSoonScreen title="Sale" icon={Receipt} />} />
        <Route path="/cash-bank" element={<ComingSoonScreen title="Cash & Bank" icon={Wallet} />} />
      </Routes>
    </AppShell>
  );
}
