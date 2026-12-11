import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { cn } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyWithBalance } from "@business-suite/core";
import { formatDateLabel } from "../lib/date-range";
import { PaymentReminder } from "./PaymentReminder";

/**
 * A customer's credit at a glance: limit used, payment terms, what's overdue, and the
 * reminder buttons while they owe something.
 */
export function PartyCreditPanel({ party }: { party: PartyWithBalance }) {
  const { t } = useTranslation("parties");
  const { data: credit } = useQuery({
    queryKey: ["parties", "credit", party.id],
    queryFn: () => window.api.getPartyCredit(party.id),
  });
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const creditDays = party.creditDays ?? status?.business.defaultCreditDays;
  const owes = Math.max(0, party.balance);
  const left = party.creditLimit != null ? party.creditLimit - owes : null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-neutral-50 px-4 py-3">
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-body">
        <Fact label={t("credit.limit")}>
          {left == null ? (
            <span className="text-neutral-500">{t("credit.noLimit")}</span>
          ) : left < 0 ? (
            <span className="font-medium text-danger-600">
              {t("credit.overLimit", {
                amount: formatMoney(-left),
                limit: formatMoney(party.creditLimit!),
              })}
            </span>
          ) : (
            t("credit.limitLeft", {
              left: formatMoney(left),
              limit: formatMoney(party.creditLimit!),
            })
          )}
        </Fact>
        {creditDays != null && <Fact label={t("credit.terms")}>{t("credit.days", { count: creditDays })}</Fact>}
        {credit && (
          <Fact label={t("credit.overdue")}>
            <span className={cn(credit.overdue > 0 ? "font-medium text-danger-600" : "text-success-700")}>
              {credit.overdue > 0 ? formatMoney(credit.overdue) : t("credit.nothingOverdue")}
            </span>
            <span className="text-caption text-neutral-500">
              {" "}
              ·{" "}
              {t("credit.oldest", {
                date: formatDateLabel(credit.oldestOpenAt),
              })}
            </span>
          </Fact>
        )}
        {credit && credit.pendingCheques > 0 && (
          <Fact label={t("credit.chequesToClear")}>{formatMoney(credit.pendingCheques)}</Fact>
        )}
        {credit && (
          <Fact label={t("credit.lastReminded")}>
            {party.remindersOff ? (
              <span className="text-neutral-500">{t("credit.remindersOff")}</span>
            ) : credit.lastRemindedAt ? (
              formatDateLabel(credit.lastRemindedAt)
            ) : (
              <span className="text-neutral-500">{t("credit.neverReminded")}</span>
            )}
          </Fact>
        )}
      </dl>
      {credit && (
        <PaymentReminder
          reminder={{
            partyId: party.id,
            name: party.name,
            phone: party.phone,
            balance: credit.balance,
            overdue: credit.overdue,
            oldestOpenAt: credit.oldestOpenAt,
            remindersOff: party.remindersOff,
          }}
        />
      )}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-caption text-neutral-500">{label}</dt>
      <dd className="text-neutral-900">{children}</dd>
    </div>
  );
}
