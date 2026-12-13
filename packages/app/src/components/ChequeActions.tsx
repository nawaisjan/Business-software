import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { MoreHorizontal } from "lucide-react";
import {
  Button,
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
import type { ChequeBatchResult, ChequeWithParty, DeleteReasonInput } from "@business-suite/core";
import { dateInputValue, formatDateLabel, parseDateInputStart } from "../lib/date-range";
import { toOptionalNumber } from "../lib/form-number";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { useCan } from "../lib/use-can";
import { useErrorToast } from "../lib/use-error-toast";
import { DeleteDialog, ENTRY_DELETE_REASONS } from "./DeleteDialog";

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
  const [dialog, setDialog] = React.useState<"clear" | "bounce" | "cancel" | "unclear" | null>(null);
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
          {cheque.status === "cleared" && (
            <DropdownMenuItem onSelect={() => setDialog("unclear")}>{t("cheques:undoClearing")}</DropdownMenuItem>
          )}
          {cheque.status !== "cleared" && (
            <DropdownMenuItem onSelect={() => setDialog("cancel")}>{t("cheques:cancel")}</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <ClearChequeModal cheques={dialog === "clear" ? [cheque] : []} onClose={() => setDialog(null)} />
      <BounceChequeModal cheques={dialog === "bounce" ? [cheque] : []} onClose={() => setDialog(null)} />
      <ChequeFixDialog
        cheque={cheque}
        kind={dialog === "cancel" || dialog === "unclear" ? dialog : null}
        onClose={() => {
          setDialog(null);
          run.reset();
        }}
        onConfirm={(kind, why) => run.mutate({ kind, cheque, why }, { onSuccess: () => setDialog(null) })}
        isLoading={run.isPending}
        error={run.error ? ipcErrorMessage(run.error) : null}
      />
    </div>
  );
}

/**
 * Cancel a waiting cheque, or undo a clearing made by mistake (plans/research/bills.md "Deleted
 * bills", step 4): asks why, says what changes, and is kept with who did it.
 */
function ChequeFixDialog({
  cheque,
  kind,
  onClose,
  onConfirm,
  isLoading,
  error,
}: {
  cheque: ChequeWithParty;
  kind: "cancel" | "unclear" | null;
  onClose: () => void;
  onConfirm: (kind: "cancel" | "unclear", why: DeleteReasonInput) => void;
  isLoading: boolean;
  error: string | null;
}) {
  const { t } = useTranslation(["cheques", "common"]);
  const amount = formatMoney(cheque.amount);
  const changes =
    kind === "unclear"
      ? [
          t(cheque.direction === "in" ? "common:deleteDialog.moneyOut" : "common:deleteDialog.moneyIn", {
            amount,
            account: cheque.accountName ?? "",
          }),
          t("cheques:fix.khataBack", { name: cheque.partyName }),
          t("cheques:fix.waitsAgain"),
        ]
      : [t("cheques:fix.noMoney")];
  return (
    <DeleteDialog
      open={kind !== null}
      title={t(kind === "unclear" ? "cheques:fix.undoTitle" : "cheques:cancelTitle", { number: cheque.number, amount })}
      changes={changes}
      reasons={ENTRY_DELETE_REASONS}
      confirmLabel={t(kind === "unclear" ? "cheques:undoClearing" : "cheques:cancel")}
      footnote={t("cheques:fix.kept")}
      isLoading={isLoading}
      error={error}
      onConfirm={(why) => kind && onConfirm(kind, why)}
      onClose={onClose}
    />
  );
}

type ChequeChange =
  | { kind: "clear"; cheques: ChequeWithParty[]; accountId: string; date: number }
  | { kind: "bounce"; cheques: ChequeWithParty[]; reason?: string; charge?: number; date: number }
  | { kind: "redeposit"; cheque: ChequeWithParty }
  | { kind: "cancel" | "unclear"; cheque: ChequeWithParty; why: DeleteReasonInput };

const total = (list: ChequeWithParty[]) => formatMoney(list.reduce((sum, c) => sum + c.amount, 0));

/**
 * One mutation for every status change: same refresh and toast wording everywhere. Clearing or
 * bouncing several (Cheques → select) goes as one call; ones that can't change are named after.
 */
function useChequeMutation() {
  const { t } = useTranslation("cheques");
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  return useMutation({
    mutationFn: async (change: ChequeChange): Promise<ChequeBatchResult | null> => {
      if ("cheque" in change) {
        if (change.kind === "redeposit") await window.api.redepositCheque(change.cheque.id);
        else if (change.kind === "cancel") await window.api.cancelCheque(change.cheque.id, change.why);
        else await window.api.undoChequeClearing(change.cheque.id, change.why);
        return null;
      }
      const [one] = change.cheques;
      if (change.cheques.length === 1 && one) {
        if (change.kind === "clear")
          await window.api.clearCheque({ chequeId: one.id, accountId: change.accountId, date: change.date });
        else await window.api.bounceCheque({ chequeId: one.id, reason: change.reason, charge: change.charge, date: change.date });
        return null;
      }
      const chequeIds = change.cheques.map((c) => c.id);
      return change.kind === "clear"
        ? window.api.clearCheques({ chequeIds, accountId: change.accountId, date: change.date })
        : window.api.bounceCheques({ chequeIds, reason: change.reason, date: change.date });
    },
    onSuccess: (batch, change) => {
      // Clearing and bouncing move the khata and the bank; every screen showing either refreshes.
      invalidateBusinessData(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["cheques"] });
      if (!batch || "cheque" in change) {
        const cheque = "cheque" in change ? change.cheque : change.cheques[0]!;
        toast.success(t(`toast.${change.kind}`, { number: cheque.number, amount: formatMoney(cheque.amount) }));
        return;
      }
      const done = change.cheques.filter((c) => batch.done.some((d) => d.id === c.id));
      const first = batch.skipped[0];
      const skipped = first && t("toast.skipped", { count: batch.skipped.length, number: first.number, reason: first.reason });
      if (done.length === 0) toast.error(skipped || t("toast.noneChanged"));
      else
        toast.success(t(`toast.${change.kind}Many`, { count: done.length, amount: total(done) }), {
          description: skipped || undefined,
        });
    },
    // The cancel and undo-clearing boxes show their own error; the others toast it.
    onError: (e, change) => change.kind !== "cancel" && change.kind !== "unclear" && showError(e),
  });
}

/** Clear one cheque, or many into the same account on the same day (one deposit slip). Empty = closed. */
export function ClearChequeModal({
  cheques,
  onClose,
  onDone = onClose,
}: {
  cheques: ChequeWithParty[];
  onClose: () => void;
  /** After it went through (e.g. also clear the ticks). */
  onDone?: () => void;
}) {
  const { t } = useTranslation(["cheques", "common"]);
  const open = cheques.length > 0;
  const [one] = cheques;
  const many = cheques.length > 1;
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
    enabled: open,
  });
  const [accountId, setAccountId] = React.useState("");
  const [date, setDate] = React.useState("");
  const run = useChequeMutation();

  React.useEffect(() => {
    if (!open) return;
    // A cheque normally clears through the bank; cash only if the shop has no bank account.
    setAccountId((accounts.find((a) => a.type !== "cash") ?? accounts[0])?.id ?? "");
    setDate(dateInputValue(Date.now()));
    run.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, one?.id, accounts.length]);

  const parsed = parseDateInputStart(date);
  const todayStart = new Date().setHours(0, 0, 0, 0);
  // A cheque clears when the bank pays it: not before its date, and not in the future. With many,
  // the ones dated later are skipped (said here, before anything happens).
  const tooEarly = parsed == null ? [] : cheques.filter((c) => parsed < c.chequeDate);
  const dateError =
    parsed == null
      ? undefined
      : parsed > todayStart
        ? t("cheques:futureDate")
        : one && !many && tooEarly.length > 0
          ? t("cheques:tooEarly", { date: formatDateLabel(one.chequeDate) })
          : many && tooEarly.length === cheques.length
            ? t("cheques:allTooEarly")
            : undefined;
  const submit = () => {
    if (!open || parsed == null || dateError || !accountId) return;
    // Today's entry keeps its time of day; a chosen past day posts at its start.
    const at = parsed === todayStart ? Date.now() : parsed;
    run.mutate({ kind: "clear", cheques, accountId, date: at }, { onSuccess: onDone });
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={
        !one
          ? ""
          : many
            ? t("cheques:clearManyTitle", { count: cheques.length, amount: total(cheques) })
            : t("cheques:clearTitle", { number: one.number, amount: formatMoney(one.amount) })
      }
      description={
        !one
          ? undefined
          : many
            ? t("cheques:clearManyHint")
            : t(one.direction === "in" ? "cheques:clearInHint" : "cheques:clearOutHint", { name: one.partyName })
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={submit} isLoading={run.isPending} disabled={!!dateError || parsed == null || !accountId}>
            {many ? t("cheques:clearMany", { count: cheques.length - tooEarly.length }) : t("cheques:clear")}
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
          label={t(cheques.every((c) => c.direction === "out") ? "cheques:paidFrom" : "cheques:depositedTo")}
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
          min={one && !many ? dateInputValue(one.chequeDate) : undefined}
          max={dateInputValue(Date.now())}
          onChange={(e) => setDate(e.target.value)}
          error={dateError}
          hint={many && !dateError && tooEarly.length > 0 ? t("cheques:someTooEarly", { count: tooEarly.length }) : undefined}
        />
      </form>
    </Modal>
  );
}

/** Mark one cheque bounced (with an optional bank charge for a received one), or many with one reason. Empty = closed. */
export function BounceChequeModal({
  cheques,
  onClose,
  onDone = onClose,
}: {
  cheques: ChequeWithParty[];
  onClose: () => void;
  /** After it went through (e.g. also clear the ticks). */
  onDone?: () => void;
}) {
  const { t } = useTranslation(["cheques", "common"]);
  const open = cheques.length > 0;
  const [one] = cheques;
  const many = cheques.length > 1;
  const [reason, setReason] = React.useState("");
  const [charge, setCharge] = React.useState("");
  const run = useChequeMutation();

  React.useEffect(() => {
    if (!open) return;
    setReason("");
    setCharge("");
    run.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, one?.id]);

  const chargeValue = toOptionalNumber(charge);
  const submit = () => {
    if (!open) return;
    run.mutate(
      {
        kind: "bounce",
        cheques,
        reason: reason.trim() || undefined,
        charge: many ? undefined : chargeValue || undefined,
        date: Date.now(),
      },
      { onSuccess: onDone },
    );
  };

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={
        !one
          ? ""
          : many
            ? t("cheques:bounceManyTitle", { count: cheques.length, amount: total(cheques) })
            : t("cheques:bounceTitle", { number: one.number, amount: formatMoney(one.amount) })
      }
      description={
        !one
          ? undefined
          : many
            ? t("cheques:bounceManyHint")
            : one.status === "cleared"
              ? t("cheques:bounceClearedHint", { name: one.partyName })
              : t("cheques:bouncePendingHint")
      }
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button variant="destructive" onClick={submit} isLoading={run.isPending}>
            {many ? t("cheques:bounceMany", { count: cheques.length }) : t("cheques:bounce")}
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
        {!many && one?.direction === "in" && (
          <Input
            label={t("cheques:bounceCharge")}
            type="number"
            min={0}
            step="any"
            hint={t("cheques:bounceChargeHint", { name: one.partyName })}
            value={charge}
            onChange={(e) => setCharge(e.target.value)}
          />
        )}
      </form>
    </Modal>
  );
}
