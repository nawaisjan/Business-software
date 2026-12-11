import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pencil } from "lucide-react";
import { Button, Card, Checkbox, Input, Modal, SkeletonRows, cn, useToast, CardTitle } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import type { ItemBranchView } from "@business-suite/core";
import { QueryView } from "./QueryStates";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { useSessionStore } from "../lib/session-store";

/** Set one branch's selling of the item: on or off, and its own price (empty = the item's price). */
function BranchSellingModal({
  itemId,
  itemName,
  itemPrice,
  branch,
  onClose,
}: {
  itemId: string;
  itemName: string;
  itemPrice: number;
  branch: ItemBranchView | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const [sold, setSold] = React.useState(true);
  const [price, setPrice] = React.useState("");
  const [priceError, setPriceError] = React.useState<string>();
  React.useEffect(() => {
    if (!branch) return;
    setSold(branch.sold);
    setPrice(branch.ownPrice != null ? String(toRupees(branch.ownPrice)) : "");
    setPriceError(undefined);
  }, [branch]);

  const save = useMutation({
    mutationFn: () =>
      window.api.setItemBranch({ itemId, branchId: branch!.branchId, sold, salePrice: price.trim() ? Number(price) : null }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["items"] });
      toast.success(t("items:branches.saved", { branch: branch!.name }));
      onClose();
    },
    onError: (e) => showError(e),
  });
  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (price.trim() && !(Number(price) >= 0)) return setPriceError(t("items:branches.priceInvalid"));
    save.mutate();
  };

  return (
    <Modal
      open={branch != null}
      onOpenChange={(o) => !o && onClose()}
      title={t("items:branches.editTitle", { item: itemName, branch: branch?.name ?? "" })}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={() => submit()} isLoading={save.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Checkbox
          label={t("items:branches.sellHere", { branch: branch?.name ?? "" })}
          hint={t("items:branches.sellHereHint")}
          checked={sold}
          onChange={(e) => setSold(e.target.checked)}
        />
        <Input
          label={t("items:branches.price", { branch: branch?.name ?? "" })}
          hint={t("items:branches.priceHint", { price: formatMoney(itemPrice) })}
          placeholder={String(toRupees(itemPrice))}
          inputMode="decimal"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value);
            setPriceError(undefined);
          }}
          error={priceError}
        />
      </form>
    </Modal>
  );
}

/**
 * The item's branches (plans/research/branches.md, B2): which ones sell it and at what price.
 * Shown only once the business has more than one branch. A Branch Manager changes only their
 * own branch; "new branches sell it too" is for people who work across all branches.
 */
export function ItemBranchesCard({ itemId }: { itemId: string }) {
  const { t } = useTranslation(["items", "common"]);
  const queryClient = useQueryClient();
  const showError = useErrorToast();
  const canManage = useCan("items.manage");
  const myBranchId = useSessionStore((s) => s.user?.branchId ?? null);
  const query = useQuery({ queryKey: ["items", "branches", itemId], queryFn: () => window.api.getItemBranches(itemId) });
  const [editing, setEditing] = React.useState<ItemBranchView | null>(null);
  const setAll = useMutation({
    mutationFn: (allBranches: boolean) => window.api.setItemAllBranches({ itemId, allBranches }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["items"] }),
    onError: (e) => showError(e),
  });

  return (
    <Card>
      <CardTitle>{t("items:branches.title")}</CardTitle>
      <p className="mb-3 text-caption text-neutral-500">{t("items:branches.intro")}</p>
      <QueryView query={query} compact loading={<SkeletonRows rows={2} columns={3} />}>
        {(data) =>
          data && (
            <>
              <ul className="flex flex-col divide-y divide-neutral-100" aria-label={t("items:branches.title")}>
                {data.branches.map((b) => (
                  <li key={b.branchId} className="flex items-center gap-3 py-2">
                    {/* Phones: whether it sells it goes under the name, so the name has room. */}
                    <span className="flex min-w-0 flex-1 items-center gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-1">
                      <span className="min-w-0 max-w-full flex-1 truncate text-body font-medium text-neutral-900">{b.name}</span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-caption",
                          b.sold ? "bg-success-50 text-success-700" : "bg-neutral-100 text-neutral-500",
                        )}
                      >
                        {t(b.sold ? "items:branches.sells" : "items:branches.notSold")}
                      </span>
                    </span>
                    <span className="w-44 text-end max-sm:w-auto text-body tabular-nums text-neutral-900">
                      {b.sold ? formatMoney(b.ownPrice ?? data.salePrice) : "—"}
                      {b.sold && (
                        <span className="block text-caption text-neutral-500">
                          {t(b.ownPrice != null ? "items:branches.ownPrice" : "items:branches.itemPrice")}
                        </span>
                      )}
                    </span>
                    {canManage && (!myBranchId || myBranchId === b.branchId) ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("items:branches.edit", { branch: b.name })}
                        onClick={() => setEditing(b)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : (
                      <span className="w-9" />
                    )}
                  </li>
                ))}
              </ul>
              {canManage && !myBranchId && (
                <Checkbox
                  className="mt-3 border-t border-neutral-100 pt-3"
                  label={t("items:branches.newBranches")}
                  hint={t("items:branches.newBranchesHint")}
                  checked={data.allBranches}
                  disabled={setAll.isPending}
                  onChange={(e) => setAll.mutate(e.target.checked)}
                />
              )}
              <BranchSellingModal
                itemId={itemId}
                itemName={data.name}
                itemPrice={data.salePrice}
                branch={editing}
                onClose={() => setEditing(null)}
              />
            </>
          )
        }
      </QueryView>
    </Card>
  );
}
