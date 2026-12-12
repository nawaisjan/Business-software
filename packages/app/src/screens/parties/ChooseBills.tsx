import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { Input, cn } from "@business-suite/ui";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";
import type { OpenBill } from "@business-suite/core";
import { formatDateLabel } from "../../lib/date-range";

/** Paisa per bill the payment is for; null = not chosen (it settles the oldest bills first). */
export type BillChoice = Record<string, number> | null;

/** The payment's links as the API takes them (rupees); none when not chosen. */
export function choiceToLinks(choice: BillChoice) {
  if (!choice) return undefined;
  return Object.entries(choice)
    .filter(([, amount]) => amount > 0)
    .map(([billId, amount]) => ({ billId, amount: toRupees(amount) }));
}

/** Spreads `amount` paisa over the bills, oldest first. */
function oldestFirst(bills: OpenBill[], amount: number): Record<string, number> {
  const choice: Record<string, number> = {};
  let left = amount;
  for (const bill of bills) {
    if (left <= 0) break;
    choice[bill.id] = Math.min(bill.owed, left);
    left -= choice[bill.id]!;
  }
  return choice;
}

/** The bills this payment can be linked to, oldest first (editing a payment: as if it weren't there). */
export function useOpenBills(partyId: string | null, direction: "in" | "out", entryId?: string) {
  const query = useQuery({
    queryKey: ["parties", partyId, "open-bills", entryId ?? null],
    queryFn: () => window.api.getOpenBills(partyId!, entryId),
    enabled: !!partyId,
  });
  const kind = direction === "in" ? "sale" : "purchase";
  return { ...query, bills: React.useMemo(() => (query.data ?? []).filter((b) => b.kind === kind), [query.data, kind]) };
}

/**
 * "Choose bills" in a payment (plans/research/bill-payments.md): optional, so a shop that never
 * links anything isn't slowed down. Opening it spreads the amount over the oldest bills; the user
 * can untick bills or change amounts. Whatever isn't on a bill is kept as an advance.
 */
export function ChooseBills({
  bills,
  amount,
  value,
  onChange,
}: {
  bills: OpenBill[];
  /** The payment (paisa). */
  amount: number;
  value: BillChoice;
  onChange: (next: BillChoice) => void;
}) {
  const { t } = useTranslation("parties");
  // Opened here, the choice follows the amount (oldest first) until the user changes a bill.
  // A payment's saved links (editing it) are kept as they are.
  const [touched, setTouched] = React.useState(true);
  React.useEffect(() => {
    if (value && !touched) onChange(oldestFirst(bills, amount));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount]);

  if (bills.length === 0) return null;
  const chosen = value ? Object.values(value).reduce((s, a) => s + a, 0) : 0;
  const left = amount - chosen;
  const set = (next: Record<string, number>) => {
    setTouched(true);
    onChange(next);
  };

  return (
    <section className="rounded-lg border border-neutral-200">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start"
        aria-expanded={value !== null}
        onClick={() => {
          setTouched(false);
          onChange(value ? null : oldestFirst(bills, amount));
        }}
      >
        <span className="flex flex-col">
          <span className="text-body font-medium text-neutral-900">{t("chooseBills.title")}</span>
          <span className="text-caption text-neutral-500">
            {value ? t("chooseBills.chosenHint") : t("chooseBills.hint", { count: bills.length })}
          </span>
        </span>
        <ChevronDown
          className={cn("h-4 w-4 shrink-0 text-neutral-500 transition-transform", value && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {value && (
        <div className="border-t border-neutral-200">
          <ul>
            {bills.map((bill) => {
              const picked = value[bill.id] !== undefined;
              const label = bill.number ?? t("chooseBills.billOf", { date: formatDateLabel(bill.date) });
              return (
                <li key={bill.id} className="flex items-center gap-3 border-b border-neutral-100 px-3 py-2 last:border-0">
                  <input
                    type="checkbox"
                    className="h-4 min-h-0 w-4 shrink-0 accent-accent-600"
                    checked={picked}
                    aria-label={label}
                    onChange={(e) => {
                      const { [bill.id]: _dropped, ...rest } = value;
                      set(e.target.checked ? { ...rest, [bill.id]: Math.min(bill.owed, Math.max(left, 0)) } : rest);
                    }}
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-body text-neutral-900">{label}</span>
                    <span className="text-caption text-neutral-500">
                      {bill.number && `${formatDateLabel(bill.date)} · `}
                      {t("chooseBills.due", { amount: formatMoney(bill.owed) })}
                    </span>
                  </span>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    inputMode="decimal"
                    className="w-28 text-end"
                    aria-label={t("chooseBills.amountFor", { bill: label })}
                    value={picked ? toRupees(value[bill.id]!) : ""}
                    onChange={(e) => {
                      // Never more than the bill still owes.
                      const typed = Math.min(e.target.value === "" ? 0 : toPaisa(Number(e.target.value)), bill.owed);
                      const { [bill.id]: _dropped, ...rest } = value;
                      set(typed > 0 ? { ...rest, [bill.id]: typed } : rest);
                    }}
                  />
                </li>
              );
            })}
          </ul>
          <p
            className={cn(
              "border-t border-neutral-200 px-3 py-2 text-caption",
              left < 0 ? "font-medium text-danger-600" : "text-neutral-600",
            )}
            role={left < 0 ? "alert" : undefined}
          >
            {left < 0
              ? t("chooseBills.tooMuch", { amount: formatMoney(-left) })
              : t("chooseBills.leftOver", { amount: formatMoney(left) })}
          </p>
        </div>
      )}
    </section>
  );
}
