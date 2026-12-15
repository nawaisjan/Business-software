import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ChevronDown, Plus, Repeat, X } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, cn } from "@business-suite/ui";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";
import type { HeldScreen } from "@business-suite/core";
import { creditLimitExcess } from "@business-suite/core/client";
import { useDraftState } from "../lib/draft-store";

/** One way the customer pays. amount (rupees) undefined = "the rest of the bill". */
export interface Tender {
  accountId: string;
  amount?: number;
}

/** A sale return's exchange credit applied to this bill (paisa). */
export interface ExchangeCredit {
  returnId: string;
  returnNumber: string;
  amount: number;
}

export type PaymentProblem = "bankOverBill" | "walkInShort" | "creditCovers" | null;

export interface PaymentSummary {
  /** Tenders for createSale (rupees, > 0 only). */
  payments: { accountId: string; amount: number }[];
  /** Paisa still to pay after the exchange credit. */
  due: number;
  /** Paisa: change from cash, left on the khata, or credit paid out. */
  change: number;
  onKhata: number;
  paidOut: number;
  problem: PaymentProblem;
}

/**
 * The same rules core applies (invoice/settle-sale-payment.ts), shown live: change only
 * from cash; card/bank can't exceed the bill; a walk-in pays in full; a customer's
 * shortfall goes on their khata; credit beyond the bill is paid out in cash.
 */
export function summarizePayment(
  tenders: Tender[],
  isCash: (accountId: string) => boolean,
  totalPaisa: number,
  credit: number,
  hasParty: boolean,
): PaymentSummary {
  const due = totalPaisa - credit;
  if (due <= 0) {
    const hasTenders = tenders.some((t) => (t.amount ?? 0) > 0);
    return {
      payments: [],
      due: 0,
      change: 0,
      onKhata: 0,
      paidOut: -due,
      problem: hasTenders ? "creditCovers" : null,
    };
  }
  const fixed = tenders.reduce((s, t) => s + (t.amount != null ? toPaisa(t.amount) : 0), 0);
  let autoLeft = Math.max(0, due - fixed);
  const resolved = tenders.map((t) => {
    if (t.amount != null) return { accountId: t.accountId, paisa: toPaisa(t.amount) };
    const paisa = autoLeft;
    autoLeft = 0;
    return { accountId: t.accountId, paisa };
  });
  const paid = resolved.reduce((s, r) => s + r.paisa, 0);
  const nonCash = resolved.filter((r) => !isCash(r.accountId)).reduce((s, r) => s + r.paisa, 0);
  const problem: PaymentProblem = nonCash > due ? "bankOverBill" : !hasParty && paid < due ? "walkInShort" : null;
  return {
    payments: resolved.filter((r) => r.paisa > 0).map((r) => ({ accountId: r.accountId, amount: toRupees(r.paisa) })),
    due,
    change: !hasParty ? Math.max(0, paid - due) : 0,
    onKhata: hasParty ? Math.max(0, due - paid) : 0,
    paidOut: 0,
    problem,
  };
}

/** Tender + exchange-credit state for a screen's cart (kept with its draft, held bills too). */
export function usePaymentTenders(screen: HeldScreen, totalPaisa: number, hasParty: boolean) {
  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts({ forPayments: true }),
  });
  const cashAccountId = accounts.find((a) => a.type === "cash")?.id ?? "";
  const [stored, setTenders] = useDraftState<Tender[]>(`${screen}.tenders`, []);
  const [exchange, setExchange] = useDraftState<ExchangeCredit | null>(`${screen}.exchange`, null);
  // Nothing chosen yet = the whole bill in cash.
  const tenders = stored.length ? stored : cashAccountId ? [{ accountId: cashAccountId }] : [];
  const isCash = (id: string) => accounts.find((a) => a.id === id)?.type === "cash";
  const summary = summarizePayment(tenders, isCash, totalPaisa, exchange?.amount ?? 0, hasParty);
  return { accounts, tenders, setTenders, exchange, setExchange, summary };
}

export function PaymentTenders({
  state,
  partyId,
  className,
  showStatus = true,
}: {
  state: ReturnType<typeof usePaymentTenders>;
  /** The bill's customer (null = walk-in). */
  partyId: string | null;
  className?: string;
  /** Change / khata / problem line (off when the screen shows its own, larger). */
  showStatus?: boolean;
}) {
  const { t } = useTranslation("sales");
  const hasParty = partyId != null;
  const { accounts, tenders, setTenders, exchange, setExchange, summary } = state;
  const { data: credits = [] } = useQuery({
    queryKey: ["exchange-credits"],
    queryFn: () => window.api.listOpenExchangeCredits(),
    enabled: !exchange,
  });
  const update = (i: number, patch: Partial<Tender>) => setTenders(tenders.map((tn, j) => (j === i ? { ...tn, ...patch } : tn)));

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {exchange && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-success-50 px-3 py-2 text-body">
          <span className="flex items-center gap-2 text-success-800">
            <Repeat className="h-4 w-4" aria-hidden="true" />
            {t("payment.credit", { number: exchange.returnNumber })}
          </span>
          <span className="flex items-center gap-1">
            <span className="tabular-nums text-success-800">−{formatMoney(exchange.amount)}</span>
            <button
              type="button"
              onClick={() => setExchange(null)}
              aria-label={t("payment.removeCredit")}
              className="rounded p-1 text-success-700 hover:bg-success-100"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </span>
        </div>
      )}

      {summary.due > 0 &&
        tenders.map((tender, i) => (
          <div key={i} className="flex items-center gap-2">
            <span className="relative flex min-w-0 flex-1">
              <select
                value={tender.accountId}
                onChange={(e) => update(i, { accountId: e.target.value })}
                aria-label={t("payment.methodFor", { n: i + 1 })}
                className="h-10 w-full appearance-none truncate rounded border border-neutral-300 bg-white pe-9 ps-3 text-body max-md:h-12 max-md:rounded-xl max-md:text-[16px]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
                aria-hidden="true"
              />
            </span>
            <input
              type="number"
              min={0}
              step="any"
              value={tender.amount ?? ""}
              placeholder={toRupees(summary.due).toString()}
              onChange={(e) =>
                update(i, {
                  amount: e.target.value === "" ? undefined : Math.max(0, Number(e.target.value) || 0),
                })
              }
              aria-label={t("payment.amountFor", { n: i + 1 })}
              className="h-10 w-28 rounded border border-neutral-300 px-2 text-end tabular-nums max-md:h-12 max-md:rounded-xl max-md:px-3 max-md:text-[16px]"
            />
            {tenders.length > 1 && (
              <button
                type="button"
                onClick={() => setTenders(tenders.filter((_, j) => j !== i))}
                aria-label={t("payment.removeMethod", { n: i + 1 })}
                className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-danger-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        ))}

      {/* Pulled back by the buttons' own padding, so their text lines up with the boxes. */}
      <div className="-ms-3 flex flex-wrap gap-2">
        {summary.due > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              // The new method takes whatever is left; earlier rows keep what they show now.
              const pinned = tenders.map((tn) => ({
                ...tn,
                amount: tn.amount ?? toRupees(summary.due),
              }));
              const left = Math.max(0, summary.due - pinned.reduce((s, tn) => s + toPaisa(tn.amount ?? 0), 0));
              const other = accounts.find((a) => !pinned.some((p) => p.accountId === a.id)) ?? accounts[0];
              if (other)
                setTenders([
                  ...pinned,
                  {
                    accountId: other.id,
                    amount: left > 0 ? toRupees(left) : undefined,
                  },
                ]);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("payment.addMethod")}
          </Button>
        )}
        {hasParty && summary.due > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setTenders(tenders.slice(0, 1).map((tn) => ({ ...tn, amount: 0 })))}
          >
            {t("payment.allOnKhata")}
          </Button>
        )}
        {!exchange && credits.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="sm">
                <Repeat className="h-4 w-4" aria-hidden="true" />
                {t("payment.useCredit")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {credits.map((c) => (
                <DropdownMenuItem
                  key={c.returnId}
                  onSelect={() =>
                    setExchange({
                      returnId: c.returnId,
                      returnNumber: c.returnNumber,
                      amount: c.amount,
                    })
                  }
                >
                  {c.returnNumber} · {c.partyName ?? t("held.walkIn")} · {formatMoney(c.amount)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {showStatus && (
        <div role="status" className="flex flex-col gap-0.5 text-body empty:-mt-3">
          {summary.problem ? (
            <span className="text-danger-600">{t(`payment.problem.${summary.problem}`)}</span>
          ) : summary.paidOut > 0 ? (
            <span className="font-medium text-neutral-900">
              {t("payment.giveBack", { amount: formatMoney(summary.paidOut) })}
            </span>
          ) : summary.change > 0 ? (
            <span className="font-medium text-neutral-900">{t("payment.change", { amount: formatMoney(summary.change) })}</span>
          ) : summary.onKhata > 0 ? (
            <span className="text-neutral-700">{t("payment.onKhata", { amount: formatMoney(summary.onKhata) })}</span>
          ) : null}
        </div>
      )}
      {partyId && <CreditLimitWarning partyId={partyId} onKhata={summary.onKhata} />}
    </div>
  );
}

/** Warn-only (plans/research/credit-control.md): this bill's khata part would take the customer past their limit. */
function CreditLimitWarning({ partyId, onKhata }: { partyId: string; onKhata: number }) {
  const { t } = useTranslation("sales");
  // Same cache as the Khata screen's full list: balance and limit are fresh after every save.
  const { data: parties = [] } = useQuery({
    queryKey: ["parties", ""],
    queryFn: () => window.api.listParties(undefined),
  });
  const party = parties.find((p) => p.id === partyId);
  const excess = party ? creditLimitExcess(party.balance, onKhata, party.creditLimit) : 0;
  if (!party || excess === 0) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg bg-warning-50 px-3 py-2 text-caption text-warning-800">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      {t("payment.overLimit", {
        name: party.name,
        amount: formatMoney(excess),
        limit: formatMoney(party.creditLimit!),
      })}
    </p>
  );
}
