import * as React from "react";
import { useNavigate } from "react-router-dom";
import { Button, ConfirmDialog, DataTable, type DataTableColumn, type DataTableProps } from "@business-suite/ui";
import type { PaymentRow } from "@business-suite/api/admin";
import { formatMoney } from "@business-suite/types";
import { errorText, useChange } from "../lib/api";
import { formatDay, formatWhen, METHOD_LABEL, monthsText } from "../lib/format";
import { useMay } from "../lib/session";
import { Badge } from "./ShopStatus";

/** Payments received. The newest one of a shop can be cancelled if it was a mistake; nothing is ever deleted. */
export function PaymentsTable({
  rows,
  withShop,
  ...table
}: { rows: PaymentRow[]; withShop?: boolean } & Pick<DataTableProps<PaymentRow>, "pagination" | "emptyState">) {
  const navigate = useNavigate();
  const mayCancel = useMay("paymentCancel");
  const [cancelling, setCancelling] = React.useState<PaymentRow | null>(null);
  const close = () => {
    setCancelling(null);
    cancel.reset();
  };
  const cancel = useChange("paymentCancel", { done: "Payment cancelled", onSuccess: close });

  const columns: DataTableColumn<PaymentRow>[] = [
    ...(withShop
      ? [{ key: "shop", header: "Shop", render: (p: PaymentRow) => <span className="font-medium">{p.shopName}</span> }]
      : []),
    { key: "when", header: "Received", render: (p) => <span className="whitespace-nowrap">{formatWhen(p.createdAt)}</span> },
    {
      key: "covers",
      header: "Pays for",
      render: (p) => (
        <span className="whitespace-nowrap">
          {monthsText(p.months)}, until {formatDay(p.coversTo)}
        </span>
      ),
    },
    {
      key: "method",
      header: "Paid by",
      render: (p) => (
        <>
          {METHOD_LABEL[p.method]}
          {p.note && <span className="block text-caption text-neutral-500">{p.note}</span>}
        </>
      ),
    },
    { key: "admin", header: "Saved by", render: (p) => p.adminName, mobile: "hidden" },
    {
      key: "amount",
      header: "Amount",
      align: "end",
      render: (p) => (
        <span className="whitespace-nowrap tabular-nums">
          {p.cancelled && <Badge className="me-2">Cancelled</Badge>}
          <span className={p.cancelled ? "text-neutral-400 line-through" : undefined}>{formatMoney(p.amount)}</span>
        </span>
      ),
    },
  ];
  if (mayCancel)
    columns.push({
      key: "actions",
      header: "",
      align: "end",
      render: (p) =>
        p.canCancel ? (
          <Button
            variant="ghost"
            size="sm"
            className="text-danger-600"
            onClick={(e) => {
              e.stopPropagation();
              setCancelling(p);
            }}
          >
            Cancel
          </Button>
        ) : null,
    });

  return (
    <>
      <DataTable
        {...table}
        columns={columns}
        rows={rows}
        getRowId={(p) => p.id}
        onRowClick={withShop ? (p) => navigate(`/shops/${p.shopId}`) : undefined}
      />
      <ConfirmDialog
        open={!!cancelling}
        onOpenChange={(open) => !open && close()}
        title="Cancel this payment?"
        description={
          cancelling &&
          `${cancelling.shopName}'s ${formatMoney(cancelling.amount)}. The shop's end day goes back to what it was. The payment stays in the list as cancelled.`
        }
        confirmLabel="Cancel payment"
        cancelLabel="Back"
        onConfirm={() => cancelling && cancel.mutate({ paymentId: cancelling.id })}
        isLoading={cancel.isPending}
        error={cancel.error && errorText(cancel.error)}
      />
    </>
  );
}
