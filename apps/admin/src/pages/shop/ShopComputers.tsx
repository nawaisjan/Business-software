import * as React from "react";
import { Globe, Monitor } from "lucide-react";
import { Button, DataTable, EmptyState, type DataTableColumn } from "@business-suite/ui";
import type { ComputerRow } from "@business-suite/api/admin";
import { LastOnline } from "../../components/LastOnline";
import { RemoveComputer } from "../../components/RemoveComputer";
import { Badge } from "../../components/ShopStatus";
import { useMay } from "../../lib/session";

/** The shop's computers with the app, and the browsers it is signed in on. */
export function ShopComputers({ computers }: { computers: ComputerRow[] }) {
  const mayRemove = useMay("computerRemove");
  const [removing, setRemoving] = React.useState<ComputerRow | null>(null);
  const columns: DataTableColumn<ComputerRow>[] = [
    {
      key: "name",
      header: "Computer",
      render: (c) => {
        const Icon = c.browser ? Globe : Monitor;
        return (
          <span className="flex items-center gap-3">
            <Icon className="h-4 w-4 shrink-0 text-neutral-400" aria-hidden="true" />
            <span className={c.removed ? "text-neutral-500" : "font-medium"}>
              {c.name} <span className="font-normal text-neutral-500">({c.code})</span>
            </span>
            {c.removed && <Badge>Removed</Badge>}
          </span>
        );
      },
    },
    { key: "branch", header: "Branch", render: (c) => c.branchName ?? "—" },
    { key: "version", header: "App version", render: (c) => (c.browser ? "Web" : (c.appVersion ?? "Not known")) },
    { key: "online", header: "Last online", render: (c) => <LastOnline computer={c} /> },
  ];
  if (mayRemove)
    columns.push({
      key: "actions",
      header: "",
      align: "end",
      render: (c) =>
        c.removed ? null : (
          <Button variant="ghost" size="sm" className="text-danger-600" onClick={() => setRemoving(c)}>
            Remove
          </Button>
        ),
    });
  return (
    <>
      <DataTable
        columns={columns}
        rows={computers}
        getRowId={(c) => c.id}
        emptyState={
          <EmptyState
            icon={Monitor}
            title="No computers yet"
            description="The shop's computers and browsers show here once they sign in."
          />
        }
      />
      {removing && <RemoveComputer computer={removing} onClose={() => setRemoving(null)} />}
    </>
  );
}
