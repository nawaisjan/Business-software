import { useNavigate } from "react-router-dom";
import { DataTable, type DataTableColumn, type DataTableProps } from "@business-suite/ui";
import type { ActivityRow } from "@business-suite/api/admin";
import { formatWhen } from "../lib/format";

const COLUMNS: DataTableColumn<ActivityRow>[] = [
  { key: "summary", header: "What", render: (a) => a.summary },
  { key: "admin", header: "Who", render: (a) => a.adminName },
  { key: "at", header: "When", render: (a) => <span className="whitespace-nowrap">{formatWhen(a.at)}</span> },
];

/** What our team did in the panel. `linkShops`: a row about a shop opens it. */
export function ActivityTable({
  linkShops,
  ...table
}: { linkShops?: boolean } & Pick<DataTableProps<ActivityRow>, "rows" | "pagination" | "emptyState">) {
  const navigate = useNavigate();
  return (
    <DataTable
      {...table}
      columns={COLUMNS}
      getRowId={(a) => a.id}
      onRowClick={linkShops ? (a) => navigate(`/shops/${a.shopId}`) : undefined}
      isRowClickable={(a) => !!a.shopId}
    />
  );
}
