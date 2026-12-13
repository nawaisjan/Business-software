import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Repeat } from "lucide-react";
import { Button, Card, ConfirmDialog, Input, SkeletonRows, cn, useToast } from "@business-suite/ui";
import { formatMoney, type RefundMethod, type TaxKind } from "@business-suite/types";
import { InvoiceScreen } from "../../components/InvoiceScreen";
import { QueryView } from "../../components/QueryStates";
import { invalidateBusinessData } from "../../lib/invalidate";
import { ipcErrorMessage } from "../../lib/errors";
import { useDraftStore } from "../../lib/draft-store";
import type { Bill } from "../../lib/bill";

/** Sale returns refund a customer; purchase returns get money back from a supplier. */
export type ReturnKind = "sale" | "purchase";

/** i18n section with each kind's wording (same keys). */
const TEXT: Record<ReturnKind, { refund: string; done: string }> = {
  sale: { refund: "refund", done: "done" },
  purchase: { refund: "supplierRefund", done: "supplierDone" },
};

export interface SavedReturn {
  id: string;
  returnNumber: string;
  total: number;
}

export interface RefundPanelProps {
  kind: ReturnKind;
  /** Paisa going back. */
  total: number;
  /** The customer/supplier whose khata can take it; null = cash only. */
  party: { id: string; name: string } | null;
  /** Most cash that may move (null = no limit, e.g. without a bill). */
  cashCap: number | null;
  /** Posts the return with the chosen method and reason. */
  submit: (refundMethod: RefundMethod, reason: string) => Promise<SavedReturn>;
  onSaved: (saved: SavedReturn) => void;
  children?: React.ReactNode;
}

/**
 * The bottom of every return: how the money moves (cash within what was paid, or the
 * khata), why, the total, and a confirmation that names the amount.
 */
export function RefundPanel({ kind, total, party, cashCap, submit, onSaved, children }: RefundPanelProps) {
  const { t } = useTranslation(["returns", "common"]);
  const k = (key: string) => `returns:${TEXT[kind].refund}.${key}`;
  const toast = useToast();
  const queryClient = useQueryClient();
  const cashAllowed = cashCap == null || cashCap > 0;
  const [method, setMethod] = React.useState<RefundMethod>(cashAllowed || !party ? "cash" : "khata");
  const [reason, setReason] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);

  // The party can change (returns without a bill); the khata needs one.
  React.useEffect(() => {
    if (!party && method === "khata") setMethod("cash");
  }, [party, method]);

  const overCap = method === "cash" && cashCap != null && total > cashCap;

  const mutation = useMutation({
    mutationFn: () => submit(method, reason.trim()),
    onSuccess: (saved) => {
      invalidateBusinessData(queryClient);
      const toastKey = method === "exchange" ? "returns:done.creditToast" : `returns:${TEXT[kind].done}.toast`;
      toast.success(t(toastKey, { number: saved.returnNumber, amount: formatMoney(saved.total) }));
      setConfirming(false);
      onSaved(saved);
    },
  });

  return (
    <Card className="flex flex-col gap-5">
      {children}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-body font-medium text-neutral-800">{t(k("method"))}</legend>
        <MethodOption
          checked={method === "cash"}
          disabled={!cashAllowed}
          onSelect={() => setMethod("cash")}
          label={t(k("cash"))}
          hint={
            cashCap == null ? undefined : cashAllowed ? t(k("cashHint"), { amount: formatMoney(cashCap) }) : t(k("cashNoneHint"))
          }
        />
        <MethodOption
          checked={method === "khata"}
          disabled={!party}
          onSelect={() => setMethod("khata")}
          label={t(k("khata"))}
          hint={party ? t(k("khataHint")) : t(k("khataNeedsParty"))}
        />
        {kind === "sale" && (
          <MethodOption
            checked={method === "exchange"}
            disabled={false}
            onSelect={() => setMethod("exchange")}
            label={t("returns:refund.exchange")}
            hint={t("returns:refund.exchangeHint")}
          />
        )}
      </fieldset>
      <Input
        label={t("returns:refund.reason")}
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder={t("returns:refund.reasonPlaceholder")}
      />
      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-neutral-100 pt-4">
        <div>
          <p className="text-caption text-neutral-500">{t(k("total"))}</p>
          <p className="text-display tabular-nums text-neutral-900">{formatMoney(total)}</p>
          {overCap && (
            <p role="alert" className="text-caption text-danger-600">
              {t(k("overCap"), { amount: formatMoney(cashCap!) })}
            </p>
          )}
        </div>
        <Button size="lg" disabled={total <= 0 || overCap} onClick={() => setConfirming(true)}>
          {method === "exchange"
            ? t("returns:refund.submitExchange", { amount: formatMoney(total) })
            : t(k("submit"), { amount: formatMoney(total) })}
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          if (!open) mutation.reset();
        }}
        tone="default"
        title={
          method === "cash"
            ? t(k("confirmCash"), { amount: formatMoney(total) })
            : method === "exchange"
              ? t("returns:refund.confirmExchange", { amount: formatMoney(total) })
              : t(k("confirmKhata"), { amount: formatMoney(total), name: party?.name ?? "" })
        }
        description={t(k("confirmBody"))}
        confirmLabel={method === "exchange" ? t("returns:refund.confirmGiveCredit") : t(k("confirm"))}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => mutation.mutate()}
        isLoading={mutation.isPending}
        error={mutation.error ? ipcErrorMessage(mutation.error) : null}
      />
    </Card>
  );
}

function MethodOption({
  checked,
  disabled,
  onSelect,
  label,
  hint,
}: {
  checked: boolean;
  disabled: boolean;
  onSelect: () => void;
  label: string;
  hint?: string;
}) {
  return (
    <label
      className={cn(
        "flex items-start gap-3 rounded-lg border px-4 py-3",
        "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent-500",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        checked ? "border-accent-500 bg-accent-50" : "border-neutral-200 bg-white",
      )}
    >
      <input
        type="radio"
        name="refundMethod"
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        className="mt-1 accent-accent-600"
      />
      <span className="flex flex-col">
        <span className="text-body font-medium text-neutral-900">{label}</span>
        {hint && <span className="text-caption text-neutral-500">{hint}</span>}
      </span>
    </label>
  );
}

interface NoteDetail {
  id: string;
  refundMethod: string;
  returnNumber: string;
  date: number;
  /** The original bill's number, if any. */
  reference: string | null;
  partyName: string | null;
  partyPhone: string | null;
  branchId: string | null;
  total: number;
  /** Paisa of tax inside total, and how the original bill charged it (null: no sales tax or no bill). */
  tax: number;
  /** Sale returns only: further tax and advance income tax (236H) given back, inside total. */
  furtherTax?: number;
  advanceTax?: number;
  pricesIncludeTax: boolean | null;
  reason: string | null;
  lines: {
    itemName: string;
    qty: number;
    amount: number;
    tax: number;
    furtherTax?: number;
    taxRate: number | null;
    taxKind: TaxKind | null;
  }[];
}

async function loadNote(kind: ReturnKind, returnId: string): Promise<NoteDetail | null> {
  if (kind === "sale") {
    const d = await window.api.getSaleReturnDetail(returnId);
    return (
      d && {
        ...d,
        reference: d.invoiceNumber,
        lines: d.lines.map(({ refund, ...l }) => ({ ...l, amount: refund })),
      }
    );
  }
  const d = await window.api.getPurchaseReturnDetail(returnId);
  return d && { ...d, reference: d.billNumber };
}

/** A return as its printed note: a credit note for a sale return, a debit note for a purchase return. */
function noteBill(kind: ReturnKind, detail: NoteDetail): Bill {
  return {
    kind: kind === "sale" ? "creditNote" : "debitNote",
    number: detail.returnNumber,
    branchId: detail.branchId,
    against: detail.reference,
    date: detail.date,
    party: detail.partyName ? { name: detail.partyName, phone: detail.partyPhone } : null,
    // Returned against a taxed bill: each line's tax at the bill's rate, printed like the bill (plans/research/sales-tax.md).
    lines: detail.lines.map((l) => {
      const taxable = l.amount - l.tax - (l.furtherTax ?? 0);
      const tax = detail.pricesIncludeTax != null && l.taxKind ? { rate: l.taxRate, kind: l.taxKind, taxable, tax: l.tax } : null;
      return {
        name: l.itemName,
        qty: l.qty,
        unitPrice: Math.round((detail.pricesIncludeTax === false ? taxable : taxable + l.tax) / l.qty),
        amount: l.amount,
        tax,
        furtherTax: l.furtherTax,
      };
    }),
    pricesIncludeTax: detail.pricesIncludeTax,
    subtotal: detail.total - detail.tax - (detail.furtherTax ?? 0) - (detail.advanceTax ?? 0),
    discount: 0,
    tax: detail.tax,
    furtherTax: detail.furtherTax,
    advanceTax: detail.advanceTax,
    total: detail.total,
    payments: [],
    exchangeCredit: 0,
    balanceDue: 0,
    notes: detail.reason,
  };
}

/** A saved return's note, fetched fresh (for printing several from a list). */
export async function loadReturnBill(kind: ReturnKind, returnId: string): Promise<Bill> {
  const detail = await loadNote(kind, returnId);
  if (!detail) throw new Error("This return couldn't be found.");
  return noteBill(kind, detail);
}

/** After saving: the printable credit note (sale) or debit note (purchase). */
export function ReturnNote({
  kind,
  returnId,
  onDone,
  fromPos = false,
}: {
  kind: ReturnKind;
  returnId: string;
  onDone: () => void;
  /** Started from the register: an exchange goes back to its bill, not to New Sale. */
  fromPos?: boolean;
}) {
  const { t } = useTranslation(["returns", "common"]);
  const navigate = useNavigate();
  const query = useQuery({ queryKey: ["return-note", kind, returnId], queryFn: () => loadNote(kind, returnId) });

  return (
    <QueryView query={query} loading={<SkeletonRows rows={4} columns={4} className="mx-auto max-w-2xl" />}>
      {(detail) =>
        detail && (
          <InvoiceScreen
            onDone={onDone}
            extraAction={
              kind === "sale" && (
                <Button
                  variant={detail.refundMethod === "exchange" ? "primary" : "outline"}
                  onClick={() => {
                    // Exchange credit goes straight onto the new bill as a payment.
                    const screen = fromPos ? "pos" : "sale";
                    if (detail.refundMethod === "exchange") {
                      useDraftStore.getState().setValue(`${screen}.exchange`, {
                        returnId: detail.id,
                        returnNumber: detail.returnNumber,
                        amount: detail.total,
                      });
                    }
                    navigate(fromPos ? "/pos" : "/sales/new");
                  }}
                >
                  <Repeat className="h-4 w-4" aria-hidden="true" />
                  {t("returns:done.exchange")}
                </Button>
              )
            }
            invoice={noteBill(kind, detail)}
          />
        )
      }
    </QueryView>
  );
}
