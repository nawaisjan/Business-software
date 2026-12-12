import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { DataTable, EmptyState, SkeletonRows } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { AccountWithBalance, DeletedMoneyEntry } from "@business-suite/core";
import { formatDateLabel, type DateRange } from "../../lib/date-range";
import { useCan } from "../../lib/use-can";
import { QueryView } from "../../components/QueryStates";
import { BringBackCell, useDeletedColumns } from "../../components/DeletedView";
import { MoneyModal } from "./MoneyModal";

/**
 * Cash & Bank → ⋯ → Deleted entries (plans/research/bills.md "Deleted bills"): money in / out
 * entries a person deleted, with who and why. Bring back opens the form filled the same way.
 */
export function DeletedMoneyEntries({
  range,
  branchId,
  accounts,
}: {
  range: DateRange;
  branchId?: string;
  /** Open accounts, for the Bring back form. */
  accounts: AccountWithBalance[];
}) {
  const { t } = useTranslation(["cashBank", "common"]);
  const canAdd = useCan("accounts.manage");
  const [remaking, setRemaking] = React.useState<DeletedMoneyEntry | null>(null);
  const query = useQuery({
    queryKey: ["accounts", "deleted-money", range.start, range.end, branchId],
    queryFn: () => window.api.listDeletedMoneyEntries(range.start, range.end, branchId),
  });
  const deletedColumns = useDeletedColumns<DeletedMoneyEntry>(
    (r) => r.deleted,
    (r) => r.voidedAt,
  );

  return (
    <QueryView query={query} loading={<SkeletonRows rows={4} columns={5} />}>
      {(rows) => (
        <>
          <DataTable<DeletedMoneyEntry>
            rows={rows}
            getRowId={(r) => r.id}
            emptyState={
              <EmptyState
                icon={Trash2}
                title={t("cashBank:deleted.emptyTitle")}
                description={t("cashBank:deleted.emptyDescription")}
              />
            }
            columns={[
              { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date), mobile: "detail" },
              {
                key: "what",
                header: t("cashBank:book.what"),
                mobile: "title",
                render: (r) => (
                  <span className="flex flex-col">
                    {t(`cashBank:money.kinds.${r.kind}`)}
                    {(r.lender || r.category || r.note) && (
                      <span className="text-caption text-neutral-500">
                        {[r.lender ?? r.category, r.note].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </span>
                ),
              },
              { key: "account", header: t("cashBank:book.account"), render: (r) => r.accountName, mobile: "detail" },
              { key: "amount", header: t("common:total"), align: "end", render: (r) => formatMoney(r.amount), mobile: "value" },
              ...deletedColumns,
              {
                key: "actions",
                header: "",
                align: "end",
                render: (r) => (
                  <BringBackCell
                    madeAgain={r.deleted.remadeAsId ? t("common:deletedView.madeAgain") : null}
                    canBringBack={canAdd}
                    onBringBack={() => setRemaking(r)}
                  />
                ),
              },
            ]}
          />
          {remaking && (
            <MoneyModal key={remaking.id} open accounts={accounts} from={remaking} onClose={() => setRemaking(null)} />
          )}
        </>
      )}
    </QueryView>
  );
}
