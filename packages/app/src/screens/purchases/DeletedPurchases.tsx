import * as React from "react";
import { useNavigate } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { DataTable, EmptyState } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PurchaseListRow } from "@business-suite/core";
import { formatDateLabel } from "../../lib/date-range";
import { loadPurchasePrefill } from "../../lib/purchase-draft";
import { useCan } from "../../lib/use-can";
import { useErrorToast } from "../../lib/use-error-toast";
import { BringBackCell, useDeletedColumns } from "../../components/DeletedView";
import { PurchaseDetailDrawer } from "../../components/DocumentDrawers";

/**
 * Purchases → Deleted purchases (plans/research/bills.md "Deleted bills"): every purchase a person
 * deleted, with who, when and why. A row opens the bill; Bring back opens a new purchase filled the same way.
 */
export function DeletedPurchases({ rows, filtered }: { rows: PurchaseListRow[]; filtered: boolean }) {
  const { t } = useTranslation(["purchases", "common"]);
  const navigate = useNavigate();
  const showError = useErrorToast();
  const canBuy = useCan("purchases.create");
  const deletedColumns = useDeletedColumns<PurchaseListRow>(
    (r) => r.deleted,
    (r) => r.voidedAt,
  );
  const [openId, setOpenId] = React.useState<string | null>(null);

  const bringBack = useMutation({
    mutationFn: async (purchase: PurchaseListRow) => {
      const prefill = await loadPurchasePrefill(purchase.id);
      if (!prefill) throw new Error(t("purchases:deleted.notFound"));
      return prefill;
    },
    onSuccess: (prefill) => navigate("/purchases/new", { state: { prefill } }),
    onError: (e) => showError(e, t("purchases:deleted.openFailed")),
  });

  return (
    <>
      <DataTable<PurchaseListRow>
        className="shadow-none ring-0"
        rows={rows}
        getRowId={(r) => r.id}
        onRowClick={(r) => setOpenId(r.id)}
        emptyState={
          <EmptyState
            icon={Trash2}
            title={t("purchases:deleted.emptyTitle")}
            description={t(filtered ? "purchases:list.emptyFilteredDescription" : "purchases:deleted.emptyDescription")}
          />
        }
        columns={[
          { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date), mobile: "detail" },
          { key: "number", header: t("purchases:billNumber"), render: (r) => r.billNumber ?? "—", mobile: "detail" },
          {
            key: "supplier",
            header: t("purchases:supplier"),
            render: (r) => r.partyName ?? t("purchases:cashPurchase"),
            mobile: "title",
          },
          { key: "total", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total), mobile: "value" },
          ...deletedColumns,
          {
            key: "actions",
            header: "",
            align: "end",
            render: (r) => (
              <BringBackCell
                madeAgain={r.deleted?.remadeAsId ? t("common:deletedView.madeAgain") : null}
                canBringBack={canBuy}
                isLoading={bringBack.isPending && bringBack.variables?.id === r.id}
                onBringBack={() => bringBack.mutate(r)}
              />
            ),
          },
        ]}
      />
      <PurchaseDetailDrawer purchaseId={openId} onClose={() => setOpenId(null)} />
    </>
  );
}
