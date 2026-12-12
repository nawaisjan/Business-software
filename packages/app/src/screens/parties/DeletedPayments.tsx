import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button, DataTable, Modal } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { DeletedPartyPayment } from "@business-suite/core";
import { formatDateLabel } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";
import { BringBackCell, useDeletedColumns } from "../../components/DeletedView";

/**
 * A party's deleted You gave / You got (plans/research/bills.md "Deleted bills"): they left the
 * khata, so a small "Deleted entries (2)" button under it opens them, with who deleted each and
 * why. Shown to those who see reports; Bring back opens the payment form filled the same way.
 */
export function DeletedPaymentsButton({
  partyId,
  onBringBack,
}: {
  partyId: string;
  onBringBack: (payment: DeletedPartyPayment) => void;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const canSee = useCan("reports.view");
  const canPay = useCan("parties.payments");
  const [open, setOpen] = React.useState(false);
  const query = useQuery({
    queryKey: ["parties", "deleted-payments", partyId],
    queryFn: () => window.api.listDeletedPartyPayments(partyId),
    enabled: canSee,
  });
  const deletedColumns = useDeletedColumns<DeletedPartyPayment>(
    (r) => r.deleted,
    (r) => r.deletedAt,
  );
  const rows = query.data ?? [];
  if (rows.length === 0) return null;

  return (
    <>
      <Button variant="ghost" size="sm" className="self-start text-neutral-600" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        {t("parties:deletedPayments.button", { count: rows.length })}
      </Button>
      <Modal open={open} onOpenChange={setOpen} title={t("parties:deletedPayments.title")} className="max-w-3xl">
        <DataTable<DeletedPartyPayment>
          rows={rows}
          getRowId={(r) => r.id}
          columns={[
            { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date), mobile: "detail" },
            {
              key: "what",
              header: t("parties:deletedPayments.what"),
              mobile: "title",
              render: (r) => (
                <span className="flex flex-col">
                  {t(r.amountDelta < 0 ? "parties:youGot" : "parties:youGave")}
                  {(r.accountName || r.note) && (
                    <span className="text-caption text-neutral-500">{[r.accountName, r.note].filter(Boolean).join(" · ")}</span>
                  )}
                </span>
              ),
            },
            {
              key: "amount",
              header: t("common:total"),
              align: "end",
              mobile: "value",
              render: (r) => formatMoney(Math.abs(r.amountDelta)),
            },
            ...deletedColumns,
            {
              key: "actions",
              header: "",
              align: "end",
              render: (r) => (
                <BringBackCell
                  madeAgain={r.deleted.remadeAsId ? t("common:deletedView.madeAgain") : null}
                  canBringBack={canPay}
                  onBringBack={() => {
                    setOpen(false);
                    onBringBack(r);
                  }}
                />
              ),
            },
          ]}
        />
      </Modal>
    </>
  );
}
