import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { MoreHorizontal } from "lucide-react";
import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Modal,
  Select,
  cn,
  useToast,
} from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { ChequeWithParty } from "@business-suite/core";
import { dateInputValue, formatDateLabel, parseDateInputStart } from "../lib/date-range";
import { toOptionalNumber } from "../lib/form-number";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";

const STATUS_TONE: Record<ChequeWithParty["status"], string> = {
  pending: "bg-warning-50 text-warning-800",
  cleared: "bg-success-50 text-success-800",
  bounced: "bg-danger-50 text-danger-700",
  cancelled: "bg-neutral-100 text-neutral-600",
};

/** "To clear", "Cleared", "Bounced", "Cancelled"; a waiting cheque past its date reads "Due". */
export function ChequeStatus({ cheque }: { cheque: ChequeWithParty }) {
  const { t } = useTranslation("cheques");
  const due = cheque.status === "pending" && cheque.chequeDate <= Date.now();
  return (
    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-caption font-medium", STATUS_TONE[cheque.status])}>
      {due ? t("status.due") : t(`status.${cheque.status}`)}
    </span>
  );
}

/**
 * What can happen next to a cheque: clear, bounce, deposit again, cancel. Each moves (or stops)
 * real money, so only people who manage cash and bank accounts see them.
 */
export function ChequeActions({ cheque }: { cheque: ChequeWithParty }) {
  const { t } = useTranslation(["cheques", "common"]);
  const canManage = useCan("accounts.manage");
  const [dialog, setDialog] = React.useState<"clear" | "bounce" | "cancel" | null>(null);
  const run = useChequeMutation();
  if (!canManage || cheque.status === "cancelled") return null;

  const label = t("cheques:actionsFor", { number: cheque.number });
  return (
    // Rows open the party's khata; these buttons must not.
    <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
      {cheque.status === "pending" && (
        <Button size="sm" variant="outline" onClick={() => setDialog("clear")}>
          {t("cheques:clear")}
        </Button>
      )}
      {cheque.status === "bounced" && (
        <Button size="sm" variant="outline" isLoading={run.isPending} onClick={() => run.mutate({ kind: "redeposit", cheque })}>
          {t("cheques:redeposit")}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={label} title={label}>
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {cheque.status !== "bounced" && (
            <DropdownMenuItem onSelect={() => setDialog("bounce")}>{t("cheques:bounce")}</DropdownMenuItem>
          )}
          {cheque.status !== "cleared" && (
            <DropdownMenuItem onSelect={() => setDialog("cancel")}>{t("cheques:cancel")}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <ClearChequeModal cheque={dialog === "clear" ? cheque : null} onClose={() => setDialog(null)} />
      <BounceChequeModal cheque={dialog === "bounce" ? cheque : null} onClose={() => setDialog(null)} />
      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(open) => {
          if (!open) {
            setDialog(null);
            run.reset();
          }
        }}
        tone="danger"
        title={t("cheques:cancelTitle", {
          number: cheque.number,
          amount: formatMoney(cheque.amount),
        })}
        description={t("cheques:cancelDescription")}
        confirmLabel={t("cheques:cancel")}
        cancelLabel={t("common:cancelAction")}
        isLoading={run.isPending}
        error={run.error ? ipcErrorMessage(run.error) : null}
        onConfirm={() => run.mutate({ kind: "cancel", cheque }, { onSuccess: () => setDialog(null) })}
      />
    </div>
  );
}

type ChequeChange =
  | { kind: "clear"; cheque: ChequeWithParty; accountId: string; date: number }
  | {
      kind: "bounce";
      cheque: ChequeWithParty;
      reason?: string;
      charge?: number;
      date: number;
    }
  | { kind: "redeposit" | "cancel"; cheque: ChequeWithParty };

/** One mutation for every status change: same refresh and toast wording everywhere. */
function useChequeMutation() {
  const { t } = useTranslation("cheques");
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  return useMutation({
    mutationFn: (change: ChequeChange) => {
      switch (change.kind) {
        case "clear":
          return window.api.clearCheque({
            chequeId: change.cheque.id,
            accountId: change.accountId,
            date: change.date,
          });
        case "bounce":
          return window.api.bounceCheque({
            chequeId: change.cheque.id,
            reason: change.reason,
            charge: change.charge,
            date: change.date,
          });
        case "redeposit":
          return window.api.redepositCheque(change.cheque.id);
        case "cancel":
          return window.api.cancelCheque(change.cheque.id);
      }
    },
    onSuccess: (_saved, change) => {
      // Clearing and bouncing move the khata and the bank; every screen showing either refreshes.
      invalidateBusinessData(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["cheques"] });
      toast.success(
        t(`toast.${change.kind}`, {
          number: change.cheque.number,
          amount: formatMoney(change.cheque.amount),
        }),
      );
    },
    // The cancel dialog shows its own error; the others toast it.
    onError: (e, change) => change.kind !== "cancel" && showError(e),
  });
}

function ClearChequeModal({ cheque, onClose }: { cheque: ChequeWithParty | null; onClose: () => void }) {
  const { t } = useTranslation(["cheques", "common"]);
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
    enabled: !!cheque,
  });
  const [accountId, setAccountId] = React.useState("");
  const [date, setDate] = React.useState("");
  const run = useChequeMutation();

  React.useEffect(() => {
    if (!cheque) return;
    // A cheque normally clears through the bank; cash only if the shop has no bank account.
    setAccountId((accounts.find((a) => a.type !== "cash") ?? accounts[0])?.id ?? "");
    setDate(dateInputValue(Date.now()));
    run.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cheque?.id, accounts.length]);

  const parsed = parseDateInputStart(date);
  const todayStart = new Date().setHours(0, 0, 0, 0);
  // A cheque clears when the bank pays it: not before its date, and not in the future.
  const dateError =
    !cheque || parsed == null
      ? undefined
      : parsed < cheque.chequeDate
        ? t("cheques:tooEarly", { date: formatDateLabel(cheque.chequeDate) })
        : parsed > todayStart
          ? t("cheques:futureDate")
          : undefined;
  const submit = () => {
    if (!cheque || parsed == null || dateError || !accountId) return;
    // Today's entry keeps its time of day; a chosen past day posts at its start.
    const at = parsed === todayStart ? Date.now() : parsed;
    run.mutate({ kind: "clear", cheque, accountId, date: at }, { onSuccess: onClose });
  };

  return (
    <Modal
      open={!!cheque}
      onOpenChange={(open) => !open && onClose()}
      title={
        cheque
          ? t("cheques:clearTitle", {
              number: cheque.number,
              amount: formatMoney(cheque.amount),
            })
          : ""
      }
      description={
        cheque
          ? t(cheque.direction === "in" ? "cheques:clearInHint" : "cheques:clearOutHint", { name: cheque.partyName })
          : undefined
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={run.isPending} disabled={!!dateError || parsed == null || !accountId}>
            {t("cheques:clear")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Select
          label={t(cheque?.direction === "out" ? "cheques:paidFrom" : "cheques:depositedTo")}
          required
          value={accountId}
          onValueChange={setAccountId}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <Input
          type="date"
          label={t("cheques:clearedOn")}
          required
          value={date}
          min={cheque ? dateInputValue(cheque.chequeDate) : undefined}
          max={dateInputValue(Date.now())}
          onChange={(e) => setDate(e.target.value)}
          error={dateError}
        />
      </form>
    </Modal>
  );
}

function BounceChequeModal({ cheque, onClose }: { cheque: ChequeWithParty | null; onClose: () => void }) {
  const { t } = useTranslation(["cheques", "common"]);
  const [reason, setReason] = React.useState("");
  const [charge, setCharge] = React.useState("");
  const run = useChequeMutation();

  React.useEffect(() => {
    if (!cheque) return;
    setReason("");
    setCharge("");
    run.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cheque?.id]);

  const chargeValue = toOptionalNumber(charge);
  const submit = () => {
    if (!cheque) return;
    run.mutate(
      {
        kind: "bounce",
        cheque,
        reason: reason.trim() || undefined,
        charge: chargeValue || undefined,
        date: Date.now(),
      },
      { onSuccess: onClose },
    );
  };

  return (
    <Modal
      open={!!cheque}
      onOpenChange={(open) => !open && onClose()}
      title={
        cheque
          ? t("cheques:bounceTitle", {
              number: cheque.number,
              amount: formatMoney(cheque.amount),
            })
          : ""
      }
      description={
        cheque?.status === "cleared" ? t("cheques:bounceClearedHint", { name: cheque.partyName }) : t("cheques:bouncePendingHint")
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button variant="destructive" onClick={submit} isLoading={run.isPending}>
            {t("cheques:bounce")}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          label={t("cheques:bounceReason")}
          placeholder={t("cheques:bounceReasonPlaceholder")}
          maxLength={120}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {cheque?.direction === "in" && (
          <Input
            label={t("cheques:bounceCharge")}
            type="number"
            min={0}
            step="any"
            hint={t("cheques:bounceChargeHint", { name: cheque.partyName })}
            value={charge}
            onChange={(e) => setCharge(e.target.value)}
          />
        )}
      </form>
    </Modal>
  );
}
