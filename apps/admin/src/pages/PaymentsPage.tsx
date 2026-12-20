import * as React from "react";
import { useNavigate } from "react-router-dom";
import { CheckCircle2, CreditCard } from "lucide-react";
import { Button, DataTable, EmptyState, Stat, StatCard, type DataTableColumn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { AdminSettings, DueRow } from "@business-suite/api/admin";
import { Page, Pills, QueryView } from "../components/Page";
import { PaymentsTable } from "../components/PaymentsTable";
import { RecordPayment } from "../components/RecordPayment";
import { WhatsAppButton } from "../components/SendLink";
import { EndDay, StatusBadge } from "../components/ShopStatus";
import { useCall } from "../lib/api";
import { formatDay } from "../lib/format";
import { useMay } from "../lib/session";
import { useListParams } from "../lib/use-page";

const VIEWS = [
  { value: "late", label: "Late" },
  { value: "soon", label: "Due this week" },
  { value: "received", label: "Received" },
] as const;
type View = (typeof VIEWS)[number]["value"];

export function PaymentsPage() {
  const { params, set } = useListParams();
  const view: View = VIEWS.find((v) => v.value === params.get("view"))?.value ?? "late";
  const totals = useCall("paymentsTotals", {});
  return (
    <Page
      title="Payments"
      toolbar={<Pills label="Show" value={view} options={[...VIEWS]} onChange={(next) => set({ view: next })} />}
    >
      <StatCard className="sm:grid-cols-3">
        <Stat label="Received this month" value={totals.data ? formatMoney(totals.data.receivedThisMonth) : "…"} />
        <Stat
          label="Late"
          value={totals.data?.lateShops ?? "…"}
          tone={totals.data?.lateShops ? "negative" : "neutral"}
          detail={totals.data && totals.data.lateAmount > 0 && `${formatMoney(totals.data.lateAmount)} a month`}
        />
        <Stat label="Due this week" value={totals.data?.soonShops ?? "…"} />
      </StatCard>
      {view === "received" ? <Received /> : <Due key={view} view={view} />}
    </Page>
  );
}

function Received() {
  const { page, pagination } = useListParams();
  const payments = useCall("paymentsList", { page }, { keep: true });
  return (
    <QueryView query={payments}>
      {(data) => (
        <PaymentsTable
          withShop
          rows={data.rows}
          pagination={pagination(data.total)}
          emptyState={
            <EmptyState
              icon={CreditCard}
              title="No payments yet"
              description="Open a shop and press Record payment when it pays."
            />
          }
        />
      )}
    </QueryView>
  );
}

function Due({ view }: { view: "late" | "soon" }) {
  const navigate = useNavigate();
  const { page, pagination } = useListParams();
  const due = useCall("paymentsDue", { view, page }, { keep: true });
  const settings = useCall("settingsGet", {});
  const mayRecord = useMay("paymentAdd");
  const [paying, setPaying] = React.useState<DueRow | null>(null);

  const columns: DataTableColumn<DueRow>[] = [
    {
      key: "shop",
      header: "Shop",
      render: (shop) => (
        <>
          <span className="block font-medium">{shop.name}</span>
          <span className="block text-caption font-normal text-neutral-500">{shop.ownerName ?? "No owner login"}</span>
        </>
      ),
    },
    { key: "status", header: "Status", render: (shop) => <StatusBadge status={shop.status} />, mobile: "hidden" },
    { key: "lastDay", header: "Until", render: (shop) => <EndDay shop={shop} /> },
    {
      key: "price",
      mobileRender: (shop) => (shop.monthlyPrice ? formatMoney(shop.monthlyPrice) : null),
      header: "Per month",
      align: "end",
      render: (shop) => (
        <span className="whitespace-nowrap tabular-nums">{shop.monthlyPrice ? formatMoney(shop.monthlyPrice) : "—"}</span>
      ),
    },
    {
      key: "actions",
      header: "",
      align: "end",
      render: (shop) => (
        <span className="flex justify-end gap-2" onClick={(e) => e.stopPropagation()}>
          {settings.data && shop.login && !shop.login.includes("@") && (
            <WhatsAppButton label="Remind" phone={shop.login} text={reminder(shop, settings.data)} />
          )}
          {mayRecord && (
            <Button size="sm" onClick={() => setPaying(shop)}>
              Record payment
            </Button>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <QueryView query={due}>
        {(data) => (
          <DataTable
            columns={columns}
            rows={data.rows}
            getRowId={(shop) => shop.id}
            onRowClick={(shop) => navigate(`/shops/${shop.id}`)}
            pagination={pagination(data.total)}
            emptyState={
              <EmptyState
                icon={CheckCircle2}
                title={view === "late" ? "Nobody is late" : "Nothing due this week"}
                description={
                  view === "late"
                    ? "Shops whose trial or paid time is over show here."
                    : "Shops whose time ends within 7 days show here."
                }
              />
            }
          />
        )}
      </QueryView>
      {paying && <RecordPayment shop={paying} onClose={() => setPaying(null)} />}
    </>
  );
}

/** A polite message to the owner: what, until when, how much and how to pay. */
function reminder(shop: DueRow, { howToPay }: AdminSettings): string {
  const what = shop.hasPaid ? "Business Suite" : "free trial";
  const ends = shop.status === "late" ? "ended on" : "ends on";
  return [
    `Assalam o Alaikum${shop.ownerName ? ` ${shop.ownerName}` : ""}.`,
    `The ${what} for ${shop.name} ${ends} ${formatDay(shop.lastDay!)}.`,
    shop.monthlyPrice > 0 && `To carry on, please pay ${formatMoney(shop.monthlyPrice)} for one month.`,
    howToPay,
  ]
    .filter(Boolean)
    .join("\n");
}
