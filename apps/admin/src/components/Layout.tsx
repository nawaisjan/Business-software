import * as React from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  ChevronsUpDown,
  CreditCard,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Settings,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import {
  cn,
  Drawer,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  useToast,
} from "@business-suite/ui";
import { mayCall, type AdminCall } from "@business-suite/api/admin";
import { call, errorText, setSession } from "../lib/api";
import { ROLE_LABEL } from "../lib/format";
import { useAdmin } from "../lib/session";

const PLACES: { to: string; label: string; icon: LucideIcon; needs?: AdminCall }[] = [
  { to: "/", label: "Home", icon: LayoutDashboard },
  { to: "/shops", label: "Shops", icon: Building2 },
  { to: "/payments", label: "Payments", icon: CreditCard },
  { to: "/computers", label: "Computers", icon: Monitor },
  { to: "/pin-help", label: "PIN help", icon: KeyRound },
  { to: "/activity", label: "Activity", icon: History },
  { to: "/team", label: "Team", icon: UsersRound, needs: "teamList" },
];

/** The panel's frame: the side menu (a menu button on phones) and the page. */
export function Layout({ children }: { children: React.ReactNode }) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const { pathname } = useLocation();
  const main = React.useRef<HTMLElement>(null);
  React.useEffect(() => {
    setMenuOpen(false);
    main.current?.scrollTo(0, 0);
  }, [pathname]);

  return (
    <div className="flex h-dvh overflow-hidden max-md:flex-col">
      <aside className="flex w-64 shrink-0 flex-col border-e border-neutral-200 bg-white max-md:hidden">
        <Brand className="px-5 py-5" />
        <SideMenu />
      </aside>
      <header className="flex items-center justify-between border-b border-neutral-200 bg-white py-2 pe-2 ps-4 md:hidden">
        <Brand />
        <button
          type="button"
          aria-label="Open the menu"
          onClick={() => setMenuOpen(true)}
          className="flex h-11 w-11 items-center justify-center rounded-full text-neutral-700 hover:bg-neutral-100"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <Drawer open={menuOpen} onOpenChange={setMenuOpen} title="Menu" bodyClassName="flex flex-col p-0 pt-3">
        <SideMenu />
      </Drawer>
      <main ref={main} className="min-w-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-10 md:px-8">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-center gap-2.5 whitespace-nowrap text-body font-semibold text-neutral-900", className)}>
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-600 text-white" aria-hidden="true">
        B
      </span>
      Business Suite
      <span className="rounded bg-neutral-100 px-1.5 py-0.5 text-micro font-medium text-neutral-600">Admin</span>
    </p>
  );
}

function SideMenu() {
  const admin = useAdmin();
  return (
    <>
      <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3">
        {PLACES.filter((place) => !place.needs || mayCall(admin.role, place.needs)).map((place) => (
          <NavLink
            key={place.to}
            to={place.to}
            end={place.to === "/"}
            className={({ isActive }) =>
              cn(
                "group flex h-10 items-center gap-3 rounded-lg px-3 text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:h-12",
                isActive ? "bg-accent-50 font-medium text-accent-700" : "text-neutral-700 hover:bg-neutral-100",
              )
            }
          >
            <place.icon className="h-[18px] w-[18px] shrink-0 opacity-80" aria-hidden="true" />
            {place.label}
          </NavLink>
        ))}
      </nav>
      <AccountMenu />
    </>
  );
}

function AccountMenu() {
  const admin = useAdmin();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const signOut = useMutation({
    mutationFn: () => call("signOut", {}),
    onSuccess: () => {
      setSession(client, { state: "signedOut" });
      // The next person starts at Home, not on the page this one was looking at.
      navigate("/");
    },
    onError: (error) => toast.error("Couldn't log out", { description: errorText(error) }),
  });
  return (
    <div className="border-t border-neutral-200 p-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-medium text-neutral-900">{admin.name}</span>
              <span className="block text-caption text-neutral-500">{ROLE_LABEL[admin.role]}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52">
          <DropdownMenuItem asChild>
            <NavLink to="/settings">
              <Settings className="h-4 w-4 text-neutral-400" aria-hidden="true" />
              Settings
            </NavLink>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => signOut.mutate()}>
            <LogOut className="h-4 w-4 text-neutral-400" aria-hidden="true" />
            Log out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
