import * as React from "react";
import { useParams } from "react-router-dom";
import { History, MoreHorizontal, PauseCircle } from "lucide-react";
import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Skeleton,
  SkeletonCard,
  Stat,
  StatCard,
} from "@business-suite/ui";
import { formatLogin } from "@business-suite/core/client";
import { formatMoney } from "@business-suite/types";
import type { ShopDetail } from "@business-suite/api/admin";
import { ActivityTable } from "../../components/ActivityTable";
import { Page, Pills, QueryView } from "../../components/Page";
import { PaymentsTable } from "../../components/PaymentsTable";
import { RecordPayment } from "../../components/RecordPayment";
import { WhatsAppButton } from "../../components/SendLink";
import { StatusBadge } from "../../components/ShopStatus";
import { useCall } from "../../lib/api";
import { formatDate, formatDay, timeAgo, timeLeft } from "../../lib/format";
import { useMay } from "../../lib/session";
import { useListParams } from "../../lib/use-page";
import { GiveDays, PasswordLinkDialog, SetPrice, StartShop, StopShop } from "./ShopDialogs";
import { ShopComputers } from "./ShopComputers";
import { ShopNotes } from "./ShopNotes";

const TABS = ["overview", "computers", "payments", "notes", "activity"] as const;
type Tab = (typeof TABS)[number];

export function ShopPage() {
  const { shopId } = useParams();
  const shop = useCall("shopGet", { shopId: shopId! });
  const back = { to: "/shops", label: "Back to shops" };
  if (shop.data) return <ShopView shop={shop.data} back={back} />;
  return (
    <Page title="Shop" back={back}>
      <QueryView
        query={shop}
        loading={
          <div className="flex flex-col gap-5">
            <SkeletonCard />
            <Skeleton className="h-48 w-full rounded-xl" />
          </div>
        }
      >
        {() => null}
      </QueryView>
    </Page>
  );
}

function ShopView({ shop, back }: { shop: ShopDetail; back: { to: string; label: string } }) {
  const { params, set } = useListParams();
  const tab: Tab = TABS.find((t) => t === params.get("tab")) ?? "overview";
  const connected = shop.computers.filter((c) => !c.removed).length;
  return (
    <Page
      title={shop.name}
      badge={<StatusBadge status={shop.status} />}
      back={back}
      actions={<ShopActions shop={shop} />}
      toolbar={
        <Pills<Tab>
          label="Show"
          value={tab}
          onChange={(next) => set({ tab: next === "overview" ? undefined : next })}
          options={[
            { value: "overview", label: "Overview" },
            { value: "computers", label: "Computers", count: connected },
            { value: "payments", label: "Payments", count: shop.payments.length },
            { value: "notes", label: "Notes", count: shop.notes.length },
            { value: "activity", label: "Activity" },
          ]}
        />
      }
    >
      {tab === "overview" && <Overview shop={shop} connected={connected} />}
      {tab === "computers" && <ShopComputers computers={shop.computers} />}
      {tab === "payments" && (
        <PaymentsTable
          rows={shop.payments}
          emptyState={
            <EmptyState icon={History} title="No payments yet" description="Press Record payment when this shop pays." />
          }
        />
      )}
      {tab === "notes" && <ShopNotes shopId={shop.id} notes={shop.notes} />}
      {tab === "activity" && (
        <ActivityTable
          rows={shop.activity}
          emptyState={
            <EmptyState icon={History} title="Nothing yet" description="What our team does for this shop shows here." />
          }
        />
      )}
    </Page>
  );
}

type Dialog = "payment" | "days" | "price" | "password" | "stop" | "start";

function ShopActions({ shop }: { shop: ShopDetail }) {
  const [open, setOpen] = React.useState<Dialog | null>(null);
  const isAdmin = useMay("paymentAdd");
  const close = () => setOpen(null);
  const item = (dialog: Dialog, label: string, danger = false) => (
    <DropdownMenuItem onSelect={() => setOpen(dialog)} className={danger ? "text-danger-600" : undefined}>
      {label}
    </DropdownMenuItem>
  );
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" aria-label="More actions">
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {shop.login && item("password", "New password link")}
          {isAdmin && shop.lastDay && !shop.stoppedByHand && item("days", "Give more days")}
          {isAdmin && item("price", "Change price")}
          {isAdmin && (shop.stoppedByHand ? item("start", "Start shop again") : item("stop", "Stop shop", true))}
          {!isAdmin && !shop.login && <DropdownMenuItem disabled>Nothing to do here</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {isAdmin && (
        <Button size="sm" onClick={() => setOpen("payment")}>
          Record payment
        </Button>
      )}
      {open === "payment" && <RecordPayment shop={shop} onClose={close} />}
      {open === "days" && <GiveDays shop={shop} onClose={close} />}
      {open === "price" && <SetPrice shop={shop} onClose={close} />}
      {open === "password" && <PasswordLinkDialog shop={shop} onClose={close} />}
      {open === "stop" && <StopShop shop={shop} onClose={close} />}
      {open === "start" && <StartShop shop={shop} onClose={close} />}
    </>
  );
}

function Overview({ shop, connected }: { shop: ShopDetail; connected: number }) {
  const phone = shop.login && !shop.login.includes("@") ? shop.login : null;
  return (
    <>
      {shop.status === "stopped" && (
        <div className="flex gap-3 rounded-xl border border-danger-200 bg-danger-50 px-5 py-4">
          <PauseCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger-600" aria-hidden="true" />
          <div>
            <p className="text-body font-semibold text-danger-800">This shop is stopped online</p>
            <p className="text-caption text-danger-700">
              {shop.stoppedByHand ? `Why: ${shop.stopReason}. ` : "It didn't pay in time. "}
              Its computers can still sell. Recording a payment starts it again.
            </p>
          </div>
        </div>
      )}
      <StatCard className="sm:grid-cols-3">
        <Stat
          label={shop.hasPaid || !shop.lastDay ? "Paid until" : (shop.daysLeft ?? 0) < 0 ? "Trial ended" : "Trial ends"}
          value={shop.lastDay ? formatDay(shop.lastDay) : "No end day"}
          tone={shop.status === "late" ? "negative" : "neutral"}
          detail={
            [timeLeft(shop), shop.worksUntil && `stops after ${formatDay(shop.worksUntil)}`].filter(Boolean).join(" · ") ||
            undefined
          }
        />
        <Stat
          label="Price per month"
          value={shop.monthlyPrice ? formatMoney(shop.monthlyPrice) : "Not set"}
          detail={shop.ownPrice ? "Own price" : shop.monthlyPrice > 0 && "Usual price"}
        />
        <Stat label="Last online" value={timeAgo(shop.lastOnlineAt)} />
      </StatCard>
      <Card>
        <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label="Owner">{shop.ownerName ?? "No owner login"}</Fact>
          <Fact label="Login">
            {shop.login ? formatLogin(shop.login) : "—"}
            {phone && (
              <span className="mt-2 block">
                <WhatsAppButton
                  label="Message owner"
                  phone={phone}
                  text={`Assalam o Alaikum${shop.ownerName ? ` ${shop.ownerName}` : ""}. This is Business Suite support.`}
                />
              </span>
            )}
          </Fact>
          <Fact label="Joined">{formatDate(shop.createdAt)}</Fact>
          <Fact label="Branches">{shop.branches}</Fact>
          <Fact label="Computers and browsers">{connected}</Fact>
        </dl>
      </Card>
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-neutral-500">{label}</dt>
      <dd className="mt-0.5 break-words text-body font-medium text-neutral-900">{children}</dd>
    </div>
  );
}
