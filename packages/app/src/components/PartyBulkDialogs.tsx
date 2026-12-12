import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Button, ConfirmDialog, Input, Modal, useToast } from "@business-suite/ui";
import type { PartyWithBalance } from "@business-suite/core";
import type { PartyPage } from "../lib/party-path";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { useUndoAction } from "../lib/use-undo-action";

/**
 * Customers/Suppliers → select → Delete (plans/research/khata.md). Only a settled khata can go: the
 * dialog says which ones stay before anything happens, and the toast offers Undo.
 */
export function DeletePartiesDialog({
  parties,
  page,
  onClose,
  onDone,
}: {
  /** The ones to delete; empty = closed. */
  parties: PartyWithBalance[];
  page: PartyPage;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation("parties");
  const queryClient = useQueryClient();
  const toast = useToast();
  const undo = useUndoAction();
  const withBalance = parties.filter((p) => p.balance !== 0).length;
  const deletable = parties.length - withBalance;

  const mutation = useMutation({
    mutationFn: () => window.api.deleteParties(parties.map((p) => p.id)),
    onSuccess: (result) => {
      invalidateBusinessData(queryClient);
      const ids = result.deleted.map((d) => d.id);
      if (ids.length > 0)
        toast.success(t(`pages.${page}.deletedDone`, { count: ids.length }), {
          description: result.withBalance.length > 0 ? t("bulk.kept", { count: result.withBalance.length }) : undefined,
          action: undo(() => window.api.restoreParties(ids), t(`pages.${page}.restored`, { count: ids.length })),
        });
      else toast.error(t("bulk.allHaveBalance", { count: result.withBalance.length }));
      onDone();
    },
  });

  return (
    <ConfirmDialog
      open={parties.length > 0}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
          mutation.reset();
        }
      }}
      tone={deletable === 0 ? "default" : "danger"}
      title={
        parties.length === 1
          ? t("bulk.deleteOne", { name: parties[0]!.name })
          : t(`pages.${page}.deleteMany`, { count: parties.length })
      }
      description={
        <span className="flex flex-col gap-2">
          {deletable > 0 && <span>{t("bulk.deleteDescription", { deleted: t(`pages.${page}.deleted`) })}</span>}
          {withBalance > 0 && (
            <span className="text-warning-700">
              {deletable === 0
                ? t("bulk.allHaveBalance", { count: withBalance })
                : t("bulk.someHaveBalance", { count: withBalance })}
            </span>
          )}
        </span>
      }
      confirmLabel={
        deletable === 0
          ? t("bulk.gotIt")
          : deletable === parties.length
            ? t("bulk.delete")
            : t("bulk.confirmSome", { count: deletable })
      }
      onConfirm={() => {
        if (deletable === 0) onClose();
        else mutation.mutate();
      }}
      isLoading={mutation.isPending}
      error={mutation.error ? ipcErrorMessage(mutation.error) : null}
    />
  );
}

const AREA_LIST_ID = "bulk-party-areas";

/** Customers/Suppliers → select → Set area: one area (or none) for all of them. */
export function SetPartiesAreaModal({
  partyIds,
  onClose,
  onDone,
}: {
  partyIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const queryClient = useQueryClient();
  const toast = useToast();
  const open = partyIds.length > 0;
  const [area, setArea] = React.useState("");
  React.useEffect(() => {
    if (open) setArea("");
  }, [open]);
  const { data: areas = [] } = useQuery({
    queryKey: ["parties", "areas"],
    queryFn: () => window.api.listPartyAreas(),
    enabled: open,
  });

  const mutation = useMutation({
    mutationFn: () => window.api.setPartiesDetails({ partyIds, area: area.trim() || null }),
    onSuccess: (count) => {
      invalidateBusinessData(queryClient);
      toast.success(t(area.trim() ? "parties:bulk.areaDone" : "parties:bulk.areaCleared", { count, area: area.trim() }));
      onDone();
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          onClose();
          mutation.reset();
        }
      }}
      title={t("parties:bulk.areaTitle", { count: partyIds.length })}
      description={t("parties:bulk.areaDescription")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button type="submit" form="bulk-area" isLoading={mutation.isPending}>
            {t("parties:bulk.save")}
          </Button>
        </>
      }
    >
      <form
        id="bulk-area"
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
      >
        <Input
          label={t("parties:form.area")}
          maxLength={60}
          list={AREA_LIST_ID}
          placeholder={t("parties:form.areaPlaceholder")}
          value={area}
          onChange={(e) => setArea(e.target.value)}
          autoFocus
        />
        <datalist id={AREA_LIST_ID}>
          {areas.map((a) => (
            <option key={a} value={a} />
          ))}
        </datalist>
        {mutation.error && <p className="text-caption text-danger-600">{ipcErrorMessage(mutation.error)}</p>}
      </form>
    </Modal>
  );
}
