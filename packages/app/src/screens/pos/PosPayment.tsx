import * as React from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { Button, Kbd, cn } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import { quickCashAmounts } from "@business-suite/core/client";
import { PaymentTenders, type usePaymentTenders } from "../../components/PaymentTenders";

/**
 * The payment step, inside the cart panel (plans/research/pos-ui.md): what's due, one-tap
 * cash amounts, split/khata/exchange credit (the shared tenders), the change in large type,
 * and Complete. Exact cash is F9 then Enter (Complete has the focus).
 */
export function PosPayment({
  payment,
  partyId,
  total,
  onBack,
  onComplete,
  isSaving,
  error,
  autoFocus = true,
}: {
  payment: ReturnType<typeof usePaymentTenders>;
  partyId: string | null;
  /** Paisa: the bill. */
  total: number;
  onBack: () => void;
  onComplete: () => void;
  isSaving: boolean;
  error: string | null;
  /** Focus Complete on open (exact cash = F9, Enter). Off where the panel is only shown. */
  autoFocus?: boolean;
}) {
  const { t } = useTranslation(["pos", "sales"]);
  const completeRef = React.useRef<HTMLButtonElement>(null);
  const { summary, accounts, tenders, setTenders } = payment;
  const cash = accounts.find((a) => a.type === "cash");
  const onlyCash = tenders.length === 1 && tenders[0]!.accountId === cash?.id;
  const cashGiven = onlyCash ? tenders[0]!.amount : null;

  React.useEffect(() => {
    if (autoFocus) completeRef.current?.focus();
  }, [autoFocus]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-neutral-200 p-4">
        <Button variant="ghost" size="sm" onClick={onBack}>
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          {t("pos:payment.back")} <Kbd>Esc</Kbd>
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
        <div className="flex flex-col items-center gap-1 rounded-lg bg-neutral-900 px-4 py-5 text-white">
          <span className="text-caption text-neutral-300">{t("pos:payment.due")}</span>
          <span className="text-display tabular-nums">{formatMoney(summary.due)}</span>
          {summary.due !== total && (
            <span className="text-caption text-neutral-400">{t("pos:payment.billTotal", { amount: formatMoney(total) })}</span>
          )}
        </div>

        {cash && summary.due > 0 && (
          <div className="flex flex-col gap-2">
            <span className="text-micro font-medium uppercase tracking-wide text-neutral-500">
              {t("pos:payment.cashReceived")}
            </span>
            <div className="grid grid-cols-3 gap-2">
              <QuickCash active={onlyCash && cashGiven == null} onClick={() => setTenders([])}>
                {t("pos:payment.exact")}
              </QuickCash>
              {quickCashAmounts(toRupees(summary.due)).map((amount) => (
                <QuickCash
                  key={amount}
                  active={cashGiven === amount}
                  onClick={() => setTenders([{ accountId: cash.id, amount }])}
                >
                  {formatMoney(amount * 100, { whole: true })}
                </QuickCash>
              ))}
            </div>
          </div>
        )}

        <PaymentTenders state={payment} partyId={partyId} showStatus={false} />

        <PaymentStatus summary={summary} />

        {error && (
          <p role="alert" className="rounded-lg bg-danger-50 px-3 py-2 text-body text-danger-700">
            {error}
          </p>
        )}
      </div>

      <div className="border-t border-neutral-200 p-4">
        <Button
          ref={completeRef}
          size="lg"
          className="h-14 w-full text-headline"
          onClick={onComplete}
          isLoading={isSaving}
          disabled={!!summary.problem}
        >
          {t("pos:payment.complete")}
          <Kbd className="border-white/30 bg-white/15 text-white">F9</Kbd>
        </Button>
      </div>
    </div>
  );
}

function QuickCash({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "h-11 rounded-lg border text-body font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500",
        active
          ? "border-accent-500 bg-accent-50 text-accent-800"
          : "border-neutral-300 bg-white text-neutral-800 hover:border-neutral-400 hover:bg-neutral-50",
      )}
    >
      {children}
    </button>
  );
}

/** Change, credit paid back, khata or a problem: in large type, the thing the cashier acts on. */
function PaymentStatus({ summary }: { summary: ReturnType<typeof usePaymentTenders>["summary"] }) {
  const { t } = useTranslation(["pos", "sales"]);
  if (summary.problem) {
    return (
      <p role="alert" className="rounded-lg bg-danger-50 px-4 py-3 text-body text-danger-700">
        {t(`sales:payment.problem.${summary.problem}`)}
      </p>
    );
  }
  const [label, amount, tone] =
    summary.paidOut > 0
      ? [t("pos:payment.giveBack"), summary.paidOut, "bg-warning-50 text-warning-900"]
      : summary.change > 0
        ? [t("pos:payment.change"), summary.change, "bg-success-50 text-success-900"]
        : summary.onKhata > 0
          ? [t("pos:payment.onKhata"), summary.onKhata, "bg-info-50 text-info-900"]
          : [null, 0, ""];
  if (!label) return null;
  return (
    <div role="status" className={cn("flex items-center justify-between rounded-lg px-4 py-3", tone)}>
      <span className="text-body font-medium">{label}</span>
      <span className="text-headline tabular-nums">{formatMoney(amount)}</span>
    </div>
  );
}
