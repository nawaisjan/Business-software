import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Plus, SearchX, Store } from "lucide-react";
import { Button, DataTable, EmptyState, Input, SearchBox, type DataTableColumn } from "@business-suite/ui";
import { formatLogin } from "@business-suite/core/client";
import { SHOP_STATUSES, type SendLink, type ShopRow, type ShopStatus } from "@business-suite/api/admin";
import { FormModal } from "../components/FormModal";
import { Page, Pills, QueryView } from "../components/Page";
import { SendLinkModal } from "../components/SendLink";
import { EndDay, StatusBadge } from "../components/ShopStatus";
import { useCall, useChange } from "../lib/api";
import { formatDate, STATUS_LABEL, timeAgo } from "../lib/format";
import { useListParams } from "../lib/use-page";

const COLUMNS: DataTableColumn<ShopRow>[] = [
  {
    key: "name",
    header: "Shop",
    render: (shop) => (
      <>
        <span className="block font-medium">{shop.name}</span>
        <span className="block text-caption font-normal text-neutral-500">{shop.ownerName ?? "No owner login"}</span>
      </>
    ),
  },
  {
    key: "login",
    header: "Login",
    render: (shop) => <span className="whitespace-nowrap">{shop.login ? formatLogin(shop.login) : "—"}</span>,
  },
  { key: "status", header: "Status", render: (shop) => <StatusBadge status={shop.status} />, mobile: "value" },
  { key: "lastDay", header: "Until", render: (shop) => <EndDay shop={shop} /> },
  {
    key: "online",
    header: "Last online",
    render: (shop) => <span className="whitespace-nowrap">{timeAgo(shop.lastOnlineAt)}</span>,
    mobile: "hidden",
  },
  {
    key: "joined",
    header: "Joined",
    render: (shop) => <span className="whitespace-nowrap">{formatDate(shop.createdAt)}</span>,
    mobile: "hidden",
  },
];

export function ShopsPage() {
  const navigate = useNavigate();
  const { params, set, page, pagination } = useListParams();
  const search = params.get("q") ?? "";
  const status = SHOP_STATUSES.find((s) => s === params.get("status"));
  const shops = useCall("shopsList", { status, search: search || undefined, page }, { keep: true });
  const counts = shops.data?.counts;
  const [adding, setAdding] = React.useState(false);
  const onSearch = (q: string) => set({ q });

  return (
    <Page
      title="Shops"
      actions={
        <Button size="sm" onClick={() => setAdding(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add shop
        </Button>
      }
      toolbar={
        <>
          <SearchBox value={search} onSearch={onSearch} placeholder="Shop, owner, phone or email" clearLabel="Clear search" />
          <Pills<ShopStatus | "all">
            label="Status"
            value={status ?? "all"}
            onChange={(next) => set({ status: next === "all" ? undefined : next })}
            options={[
              { value: "all", label: "All", count: counts && SHOP_STATUSES.reduce((sum, s) => sum + counts[s], 0) },
              ...SHOP_STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s], count: counts?.[s] })),
            ]}
          />
        </>
      }
    >
      <QueryView query={shops}>
        {(data) => (
          <DataTable
            columns={COLUMNS}
            rows={data.rows}
            getRowId={(shop) => shop.id}
            onRowClick={(shop) => navigate(`/shops/${shop.id}`)}
            pagination={pagination(data.total)}
            emptyState={
              search || status ? (
                <EmptyState
                  icon={SearchX}
                  title="No shop found"
                  description="Try another name or number, or look in all shops."
                  action={
                    <Button variant="outline" onClick={() => set({ q: undefined, status: undefined })}>
                      Show all shops
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Store}
                  title="No shops yet"
                  description="A shop shows here as soon as it signs up. You can also send a new owner a link to start."
                  action={<Button onClick={() => setAdding(true)}>Add shop</Button>}
                />
              )
            }
          />
        )}
      </QueryView>
      {adding && <AddShop onClose={() => setAdding(false)} />}
    </Page>
  );
}

/** A link for a new owner: they choose the password themselves, the rest is filled in for them. */
function AddShop({ onClose }: { onClose: () => void }) {
  const [shopName, setShopName] = React.useState("");
  const [ownerName, setOwnerName] = React.useState("");
  const [login, setLogin] = React.useState("");
  const [link, setLink] = React.useState<SendLink | null>(null);
  const invite = useChange("shopInvite", { onSuccess: setLink });

  if (link)
    return (
      <SendLinkModal
        link={link}
        title="Send this link to the owner"
        description={`${ownerName} opens it, picks a password, and ${shopName} starts its free trial.`}
        message={(url) => `Assalam o Alaikum ${ownerName}. Open this link to start ${shopName} on Business Suite: ${url}`}
        onClose={onClose}
      />
    );
  return (
    <FormModal
      title="Add shop"
      description="You get a link to send to the owner. They pick their own password."
      saveLabel="Make link"
      isSaving={invite.isPending}
      error={invite.error}
      onSubmit={() => invite.mutate({ shopName, ownerName, login })}
      onClose={onClose}
    >
      <Input label="Shop name" required data-autofocus value={shopName} onChange={(e) => setShopName(e.target.value)} />
      <Input label="Owner's name" required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} />
      <Input
        label="Owner's mobile number or email"
        required
        placeholder="0300 1234567"
        hint="The owner signs in with this."
        value={login}
        onChange={(e) => setLogin(e.target.value)}
      />
    </FormModal>
  );
}
