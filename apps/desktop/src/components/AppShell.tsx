import * as React from "react";
import { NavLink } from "react-router-dom";
import { LayoutDashboard, Users, Package, Receipt, ShoppingCart, Wallet, BarChart3, Settings } from "lucide-react";
import { cn } from "@business-suite/ui";

const NAV_ITEMS = [
  { to: "/", label: "Home", icon: LayoutDashboard, end: true },
  { to: "/parties", label: "Khata", icon: Users },
  { to: "/items", label: "Items", icon: Package },
  { to: "/sales", label: "Sale", icon: Receipt },
  { to: "/purchases", label: "Purchase", icon: ShoppingCart },
  { to: "/cash-bank", label: "Cash & Bank", icon: Wallet },
  { to: "/reports", label: "Reports", icon: BarChart3 },
  { to: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-screen w-screen overflow-hidden">
      <nav className="flex w-56 shrink-0 flex-col border-e border-neutral-200 bg-white py-4">
        <div className="mb-4 px-4 text-headline text-neutral-900">Business Suite</div>
        <div className="flex flex-col gap-1 px-2">
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-3 rounded px-3 py-2 text-body text-neutral-700 hover:bg-neutral-100",
                  isActive && "bg-accent-50 font-medium text-accent-700 hover:bg-accent-50",
                )
              }
            >
              <item.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>
      <main className="flex-1 overflow-y-auto p-6">{children}</main>
    </div>
  );
}
