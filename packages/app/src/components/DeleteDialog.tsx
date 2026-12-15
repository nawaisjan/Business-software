import * as React from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog, Input } from "@business-suite/ui";
import { DELETE_REASONS, formatMoney, type DeleteReason } from "@business-suite/types";
import type { DeleteEffects, DeleteReasonInput, SaleDetail } from "@business-suite/core";

/** Reasons for an entry that isn't a sale (no customer to cancel it). */
export const ENTRY_DELETE_REASONS: readonly DeleteReason[] = DELETE_REASONS.filter((r) => r !== "customer_cancelled");

/**
 * Delete a bill or money entry (plans/research/bills.md "Deleted bills"): says in simple words what
 * will change, asks why, and that it stays in Deleted. When it can't be deleted, says why instead.
 */
export function DeleteDialog({
  open,
  title,
  intro,
  changes,
  reasons = DELETE_REASONS,
  blocked,
  isLoading,
  error,
  onConfirm,
  onClose,
  confirmLabel,
  cancelLabel,
  footnote,
}: {
  open: boolean;
  title: string;
  /** What to do first, above what will change (a bill FBR has). */
  intro?: React.ReactNode;
  /** What deleting puts back ("3 items go back to stock"); shown as a list. */
  changes?: string[];
  /** The reasons offered (all of them by default). */
  reasons?: readonly DeleteReason[];
  /** Why it can't be deleted; the dialog then only explains. */
  blocked?: string | null;
  isLoading?: boolean;
  error?: string | null;
  onConfirm: (why: DeleteReasonInput) => void;
  onClose: () => void;
  /** The red button ("Delete" by default; "Cancel cheque", "Undo clearing"…). */
  confirmLabel?: string;
  /** The way out ("Cancel" by default). */
  cancelLabel?: string;
  /** The small print under the reasons (by default: it's kept and can be brought back). */
  footnote?: string;
}) {
  const { t } = useTranslation("common");
  const [reason, setReason] = React.useState<DeleteReason | null>(null);
  const [note, setNote] = React.useState("");
  const [missing, setMissing] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setReason(null);
    setNote("");
    setMissing(null);
  }, [open]);

  if (blocked)
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={(next) => !next && onClose()}
        title={title}
        description={blocked}
        confirmLabel={t("deleteDialog.gotIt")}
        cancelLabel={t("cancelAction")}
        tone="default"
        onConfirm={onClose}
      />
    );

  function confirm() {
    if (!reason) return setMissing(t("deleteDialog.pickReason"));
    if (reason === "other" && !note.trim()) return setMissing(t("deleteDialog.writeNote"));
    onConfirm({ reason, note: note.trim() || undefined });
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={title}
      description={
        intro || changes?.length ? (
          <div className="flex flex-col gap-3">
            {intro}
            {!!changes?.length && (
              <div className="flex flex-col gap-1">
                <span>{t("deleteDialog.whatHappens")}</span>
                <ul className="list-disc ps-5 text-neutral-700">
                  {changes.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : undefined
      }
      confirmLabel={confirmLabel ?? t("delete")}
      cancelLabel={cancelLabel ?? t("cancelAction")}
      tone="danger"
      onConfirm={confirm}
      isLoading={isLoading}
      error={missing ?? error}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-neutral-900">{t("deleteDialog.why")}</legend>
        {reasons.map((r) => (
          <label key={r} className="flex items-center gap-2 text-body text-neutral-700">
            <input
              type="radio"
              name="delete-reason"
              className="accent-accent-600"
              checked={reason === r}
              onChange={() => {
                setReason(r);
                setMissing(null);
              }}
            />
            {t(`deleteDialog.reasons.${r}`)}
          </label>
        ))}
        {reason && (
          <Input
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
              setMissing(null);
            }}
            maxLength={200}
            placeholder={t(reason === "other" ? "deleteDialog.noteNeeded" : "deleteDialog.noteOptional")}
            aria-label={t("deleteDialog.note")}
          />
        )}
        <p className="text-caption text-neutral-500">{footnote ?? t("deleteDialog.kept")}</p>
      </fieldset>
    </ConfirmDialog>
  );
}

/**
 * The lines every delete box shares: money moving back per account (+ goes back in, − comes out)
 * and stock that goes below zero (core's DeleteEffects).
 */
export function useDeleteEffectLines() {
  const { t } = useTranslation("common");
  return (effects: Pick<DeleteEffects, "money" | "belowZero">) => [
    ...effects.belowZero.map((b) => t("deleteDialog.belowZero", { name: b.name, after: b.after })),
    ...effects.money.map((m) =>
      t(m.amount > 0 ? "deleteDialog.moneyIn" : "deleteDialog.moneyOut", {
        amount: formatMoney(Math.abs(m.amount)),
        account: m.account,
      }),
    ),
  ];
}

/** What deleting a sale puts back, from the bill itself: items to stock, the customer's khata, money out of each account. */
export function useSaleDeleteLines() {
  const { t } = useTranslation("sales");
  return (bill: SaleDetail) => {
    const units = bill.lines.filter((l) => l.lineName == null).reduce((sum, l) => sum + l.qty, 0);
    return [
      units > 0 && t("deleteSale.stockBack", { count: units }),
      bill.partyName && t("deleteSale.khataBack", { name: bill.partyName }),
      ...bill.payments.map((p) =>
        p.amount > 0
          ? t("deleteSale.moneyOut", { amount: formatMoney(p.amount), account: p.accountName })
          : t("deleteSale.moneyIn", { amount: formatMoney(-p.amount), account: p.accountName }),
      ),
      t("deleteSale.notCounted"),
    ].filter((c): c is string => !!c);
  };
}

/** The reason as shown in lists and on the bill ("Made by mistake · wrong shop"). */
export function useDeleteReasonText() {
  const { t } = useTranslation("common");
  return (reason: DeleteReason | null, note: string | null) =>
    [reason && t(`deleteDialog.reasons.${reason}`), note].filter(Boolean).join(" · ") || "—";
}
