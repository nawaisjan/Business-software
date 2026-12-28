import * as React from "react";
import { useSheetNavigate } from "../lib/sheet-navigate";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BarChart3,
  FileText,
  LayoutDashboard,
  Package,
  PackagePlus,
  Receipt,
  ScanLine,
  Settings,
  ShoppingCart,
  Upload,
  UserPlus,
  UserRound,
  Truck,
  Users,
  Undo2,
  HandCoins,
  Clock,
  Wallet,
} from "lucide-react";
import { CommandPalette, filterCommandItems, useDebouncedValue, type CommandGroup, type CommandItem } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import { hasPermission, type Permission } from "@business-suite/core/client";
import { useSessionStore } from "../lib/session-store";
import { formatDateLabel } from "../lib/date-range";
import { partyPath } from "../lib/party-path";

interface StaticEntry {
  id: string;
  labelKey: string;
  ns: "nav" | "common" | "reports" | "purchases";
  icon: NonNullable<CommandItem["icon"]>;
  to: string;
  permission: Permission;
  keywords?: string[];
}

// Same permissions as the sidebar and the main-process map: a role never sees what it can't open.
const ACTIONS: StaticEntry[] = [
  {
    id: "new-sale",
    labelKey: "palette.actions.newSale",
    ns: "common",
    icon: Receipt,
    to: "/sales/new",
    permission: "sales.create",
    keywords: ["invoice", "bill", "sell"],
  },
  {
    id: "open-pos",
    labelKey: "palette.actions.openPos",
    ns: "common",
    icon: ScanLine,
    to: "/pos",
    permission: "sales.create",
    keywords: ["checkout", "counter", "scan"],
  },
  {
    id: "return-items",
    labelKey: "palette.actions.returnItems",
    ns: "common",
    icon: Undo2,
    to: "/returns",
    permission: "sales.return",
    keywords: ["refund", "credit note", "exchange", "wapsi"],
  },
  {
    id: "return-to-supplier",
    labelKey: "palette.actions.returnToSupplier",
    ns: "common",
    icon: Undo2,
    to: "/purchase-returns",
    permission: "purchases.create",
    keywords: ["debit note", "supplier", "wapsi"],
  },
  {
    id: "record-expense",
    labelKey: "palette.actions.recordExpense",
    ns: "common",
    icon: HandCoins,
    to: "/expenses?new=1",
    permission: "expenses.create",
    keywords: ["kharcha", "rent", "bill", "electricity"],
  },
  {
    id: "open-shift",
    labelKey: "palette.actions.openShift",
    ns: "common",
    icon: Clock,
    to: "/shift",
    permission: "shifts.manage",
    keywords: ["till", "drawer", "z report", "x report", "cash count", "close day"],
  },
  {
    id: "new-purchase",
    labelKey: "palette.actions.newPurchase",
    ns: "common",
    icon: ShoppingCart,
    to: "/purchases/new",
    permission: "purchases.create",
    keywords: ["buy", "supplier", "bill"],
  },
  {
    id: "add-item",
    labelKey: "palette.actions.addItem",
    ns: "common",
    icon: PackagePlus,
    to: "/items?new=1",
    permission: "items.manage",
    keywords: ["product", "new"],
  },
  {
    id: "add-customer",
    labelKey: "palette.actions.addCustomer",
    ns: "common",
    icon: UserPlus,
    to: "/customers?new=1",
    permission: "parties.manage",
    keywords: ["party", "khata", "new"],
  },
  {
    id: "received-payment",
    labelKey: "palette.actions.receivedPayment",
    ns: "common",
    icon: ArrowDownCircle,
    to: "/customers?pay=in",
    permission: "parties.payments",
    keywords: ["you got", "collect", "khata", "udhaar", "wasooli"],
  },
  {
    id: "gave-credit",
    labelKey: "palette.actions.gaveCredit",
    ns: "common",
    icon: ArrowUpCircle,
    to: "/customers?pay=out",
    permission: "parties.payments",
    keywords: ["you gave", "khata", "udhaar"],
  },
  {
    id: "import-parties",
    labelKey: "palette.actions.importParties",
    ns: "common",
    icon: Upload,
    to: "/parties/import",
    permission: "parties.manage",
    keywords: ["excel", "csv", "khata", "customers", "digikhata"],
  },
  {
    id: "import-items",
    labelKey: "palette.actions.importItems",
    ns: "common",
    icon: Upload,
    to: "/items/bulk-import",
    permission: "items.manage",
    keywords: ["excel", "csv", "bulk"],
  },
];

/** The phone's "+" sheet (plans/research/mobile-web.md): what an owner creates on the go, most used first. */
export const QUICK_ACTIONS = [
  "new-sale",
  "received-payment",
  "gave-credit",
  "record-expense",
  "new-purchase",
  "add-customer",
  "add-item",
].map((id) => ACTIONS.find((a) => a.id === id)!);

const PAGES: StaticEntry[] = [
  {
    id: "home",
    labelKey: "home",
    ns: "nav",
    icon: LayoutDashboard,
    to: "/",
    permission: "dashboard.view",
    keywords: ["dashboard"],
  },
  {
    id: "customers",
    labelKey: "customers",
    ns: "nav",
    icon: Users,
    to: "/customers",
    permission: "parties.view",
    keywords: ["khata", "parties", "udhaar", "gahak"],
  },
  {
    id: "suppliers",
    labelKey: "suppliers",
    ns: "nav",
    icon: Truck,
    to: "/suppliers",
    permission: "parties.view",
    keywords: ["khata", "parties", "vendors"],
  },
  {
    id: "items",
    labelKey: "items",
    ns: "nav",
    icon: Package,
    to: "/items",
    permission: "items.view",
    keywords: ["stock", "inventory", "products"],
  },
  {
    id: "cash-bank",
    labelKey: "cashBank",
    ns: "nav",
    icon: Wallet,
    to: "/cash-bank",
    permission: "accounts.manage",
    keywords: ["money", "account"],
  },
  {
    id: "reports",
    labelKey: "reports",
    ns: "nav",
    icon: BarChart3,
    to: "/reports",
    permission: "reports.view",
  },
  {
    id: "sales",
    labelKey: "sale.title",
    ns: "reports",
    icon: FileText,
    to: "/sales",
    permission: "sales.create",
    keywords: ["report", "invoices", "bills"],
  },
  {
    id: "purchases",
    labelKey: "list.title",
    ns: "purchases",
    icon: FileText,
    to: "/purchases",
    permission: "purchases.view",
    keywords: ["bills", "supplier"],
  },
  {
    id: "day-book",
    labelKey: "dayBook.title",
    ns: "reports",
    icon: FileText,
    to: "/reports/day-book",
    permission: "reports.view",
    keywords: ["report", "daily"],
  },
  {
    id: "cash-flow",
    labelKey: "cashFlow.title",
    ns: "reports",
    icon: FileText,
    to: "/reports/cash-flow",
    permission: "reports.view",
    keywords: ["report"],
  },
  {
    id: "party-statement",
    labelKey: "partyStatement.title",
    ns: "reports",
    icon: FileText,
    to: "/reports/party-statement",
    permission: "reports.view",
    keywords: ["report", "ledger"],
  },
  {
    id: "stock-summary",
    labelKey: "stockSummary.title",
    ns: "reports",
    icon: FileText,
    to: "/reports/stock-summary",
    permission: "reports.view",
    keywords: ["report", "inventory value"],
  },
  {
    id: "expiry",
    labelKey: "expiry.title",
    ns: "reports",
    icon: FileText,
    to: "/reports/expiry",
    permission: "reports.view",
    keywords: ["report", "batch", "medicine", "expired"],
  },
  {
    id: "settings",
    labelKey: "settings",
    ns: "nav",
    icon: Settings,
    to: "/settings",
    permission: "settings.manage",
    keywords: ["staff", "backup", "business"],
  },
];

/**
 * Ctrl/Cmd+K anywhere in the signed-in app: actions, screens, items, customers/suppliers
 * and invoices. Results are limited to what the user's role may open.
 */
export function AppCommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation(["common", "nav", "reports", "purchases"]);
  const navigate = useSheetNavigate();
  const role = useSessionStore((s) => s.user?.role);
  const [query, setQuery] = React.useState("");
  const search = useDebouncedValue(query.trim());
  const can = (p: Permission) => hasPermission(role, p);

  React.useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const searching = open && search.length > 0;

  const itemsQuery = useQuery({
    queryKey: ["palette", "items", search],
    queryFn: () => window.api.listItems(search),
    enabled: searching && can("items.view"),
  });
  const partiesQuery = useQuery({
    queryKey: ["palette", "parties", search],
    queryFn: () => window.api.listParties(search),
    enabled: searching && can("parties.view"),
  });
  const invoicesQuery = useQuery({
    queryKey: ["palette", "invoices", search],
    queryFn: () => window.api.searchSales(search),
    enabled: searching && can("reports.view"),
  });

  const toItem = (e: StaticEntry): CommandItem => ({
    id: e.id,
    label: t(`${e.ns}:${e.labelKey}`),
    icon: e.icon,
    keywords: e.keywords,
    onSelect: () => navigate(e.to),
  });

  const actions = filterCommandItems(ACTIONS.filter((e) => can(e.permission)).map(toItem), query);
  const pages = filterCommandItems(PAGES.filter((e) => can(e.permission)).map(toItem), query);

  const groups: CommandGroup[] = [
    {
      id: "actions",
      heading: t("common:palette.groups.actions"),
      items: actions,
    },
    { id: "pages", heading: t("common:palette.groups.pages"), items: pages },
  ];

  if (searching) {
    groups.push(
      {
        id: "items",
        heading: t("common:palette.groups.items"),
        items: (itemsQuery.data ?? []).slice(0, 6).map((item) => ({
          id: `item-${item.id}`,
          label: item.name,
          hint: [item.sku, t("common:palette.stock", { count: item.currentStock })].filter(Boolean).join(" · "),
          icon: Package,
          onSelect: () => navigate(`/items/${item.id}`),
        })),
      },
      {
        id: "parties",
        heading: t("common:palette.groups.parties"),
        items: (partiesQuery.data ?? []).slice(0, 6).map((party) => ({
          id: `party-${party.id}`,
          label: party.name,
          hint: party.phone ?? undefined,
          icon: UserRound,
          onSelect: () => navigate(partyPath(party.type, party.id)),
        })),
      },
      {
        id: "invoices",
        heading: t("common:palette.groups.invoices"),
        items: (invoicesQuery.data ?? []).map((sale) => ({
          id: `sale-${sale.id}`,
          label: `#${sale.invoiceNumber}${sale.partyName ? ` · ${sale.partyName}` : ""}`,
          hint: [formatDateLabel(sale.date), formatMoney(sale.total), sale.voidedAt ? t("common:palette.voided") : null]
            .filter(Boolean)
            .join(" · "),
          icon: Receipt,
          onSelect: () => navigate(`/sales?invoice=${encodeURIComponent(sale.id)}`),
        })),
      },
    );
  }

  const isSearching = query.trim() !== search || itemsQuery.isFetching || partiesQuery.isFetching || invoicesQuery.isFetching;

  return (
    <CommandPalette
      open={open}
      onOpenChange={onOpenChange}
      query={query}
      onQueryChange={setQuery}
      groups={groups}
      isSearching={isSearching}
      title={t("common:palette.title")}
      placeholder={t("common:palette.placeholder")}
      emptyText={t("common:palette.empty")}
      hints={{
        navigate: t("common:palette.navigate"),
        select: t("common:palette.select"),
        close: t("common:palette.close"),
      }}
    />
  );
}

/** Opens the palette on Ctrl+K / Cmd+K, even while typing, but not on top of another dialog. */
export function usePaletteHotkey(open: boolean, setOpen: (open: boolean) => void) {
  React.useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== "k") return;
      if (e.repeat) return;
      if (!open && document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      setOpen(!open);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);
}
