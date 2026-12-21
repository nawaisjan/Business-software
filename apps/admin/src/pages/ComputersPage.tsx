import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Monitor, SearchX } from "lucide-react";
import { Button, DataTable, EmptyState, SearchBox, type DataTableColumn } from "@business-suite/ui";
import type { ComputerListRow } from "@business-suite/api/admin";
import { Page, Pills, QueryView } from "../components/Page";
import { LastOnline } from "../components/LastOnline";
import { RemoveComputer } from "../components/RemoveComputer";
import { Badge } from "../components/ShopStatus";
import { useCall } from "../lib/api";
import { useMay } from "../lib/session";
import { useListParams } from "../lib/use-page";

/** Every shop's computers with the app installed: when each was last online and which version it runs. */
export function ComputersPage() {
  const navigate = useNavigate();
  const { params, set, page, pagination } = useListParams();
  const search = params.get("q") ?? "";
  const oldOnly = params.get("old") === "1";
  const computers = useCall("computersList", { search: search || undefined, oldOnly, page }, { keep: true });
  const mayRemove = useMay("computerRemove");
  const [removing, setRemoving] = React.useState<ComputerListRow | null>(null);

  const columns: DataTableColumn<ComputerListRow>[] = [
    {
      key: "name",
      header: "Computer",
      render: (c) => (
        <>
          <span className="block font-medium">
            {c.name} <span className="font-normal text-neutral-500">({c.code})</span>
          </span>
          {c.branchName && <span className="block text-caption font-normal text-neutral-500">{c.branchName}</span>}
        </>
      ),
    },
    { key: "shop", header: "Shop", render: (c) => c.shopName },
    {
      key: "version",
      header: "App version",
      render: (c) => (
        <span className="inline-flex items-center gap-2">
          {c.appVersion ?? "Not known"}
          {c.oldVersion && <Badge className="bg-warning-50 text-warning-700">Old</Badge>}
        </span>
      ),
    },
    { key: "online", header: "Last online", render: (c) => <LastOnline computer={c} /> },
  ];
  if (mayRemove)
    columns.push({
      key: "actions",
      header: "",
      align: "end",
      render: (c) => (
        <Button
          variant="ghost"
          size="sm"
          className="text-danger-600"
          onClick={(e) => {
            e.stopPropagation();
            setRemoving(c);
          }}
        >
          Remove
        </Button>
      ),
    });

  return (
    <Page
      title="Computers"
      toolbar={
        <>
          <SearchBox value={search} onSearch={(q) => set({ q })} placeholder="Shop or computer" clearLabel="Clear search" />
          <Pills
            label="App version"
            value={oldOnly ? "old" : "all"}
            onChange={(next) => set({ old: next === "old" ? "1" : undefined })}
            options={[
              { value: "all", label: "All" },
              { value: "old", label: "Old version" },
            ]}
          />
          {computers.data?.newest && (
            <span className="text-caption text-neutral-500">Newest version in use: {computers.data.newest}</span>
          )}
        </>
      }
    >
      <QueryView query={computers}>
        {(data) => (
          <DataTable
            columns={columns}
            rows={data.rows}
            getRowId={(c) => c.id}
            onRowClick={(c) => navigate(`/shops/${c.shopId}?tab=computers`)}
            pagination={pagination(data.total)}
            emptyState={
              search || oldOnly ? (
                <EmptyState icon={SearchX} title="No computer found" description="Try another name, or look at all computers." />
              ) : (
                <EmptyState
                  icon={Monitor}
                  title="No computers yet"
                  description="A computer shows here when a shop connects its app to the internet."
                />
              )
            }
          />
        )}
      </QueryView>
      {removing && <RemoveComputer computer={removing} onClose={() => setRemoving(null)} />}
    </Page>
  );
}
