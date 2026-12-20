import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { MessageCircle } from "lucide-react";
import { Button, Skeleton, SkeletonRows, useToast } from "@business-suite/ui";
import { formatMoney } from "@business-suite/types";
import type { PartyStatementResult, PartyWithBalance } from "@business-suite/core";
import { whatsAppUrl } from "@business-suite/core/client";
import { DocumentShell } from "../../components/DocumentShell";
import { DocumentHeader, PaymentDetailsBlock } from "../../components/DocumentHeader";
import { DateRangeFields } from "../../components/ListToolbar";
import { QueryView } from "../../components/QueryStates";
import { formatDateLabel, type DateRange } from "../../lib/date-range";
import { ledgerTypeLabel } from "../../lib/ledger-labels";
import { usePrintBusiness } from "../../lib/use-print-business";
import { useErrorToast } from "../../lib/use-error-toast";

const DOCUMENT_SKELETON = (
  <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 rounded-lg border border-neutral-200 bg-white p-10">
    <Skeleton className="h-8 w-1/2" />
    <Skeleton className="h-16 w-full" />
    <SkeletonRows rows={6} columns={5} />
  </div>
);

/** From the day the party was added up to today: the whole khata, until the user narrows it. */
function wholeKhata(party: PartyWithBalance): DateRange {
  const start = new Date(party.createdAt);
  start.setHours(0, 0, 0, 0);
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + 1);
  return { start: start.getTime(), end: end.getTime() };
}

/** A party's khata statement as an A4 document (plans/research/khata.md): print, save as PDF, send on WhatsApp. */
export function StatementScreen() {
  const { partyId = "" } = useParams();
  const navigate = useNavigate();
  const partiesQuery = useQuery({ queryKey: ["parties", ""], queryFn: () => window.api.listParties(undefined) });
  const party = partiesQuery.data?.find((p) => p.id === partyId);
  const done = () => navigate(`/parties?party=${partyId}`);
  return (
    <QueryView query={partiesQuery} loading={DOCUMENT_SKELETON}>
      {() => (party ? <Statement party={party} onDone={done} /> : <NotFound onDone={done} />)}
    </QueryView>
  );
}

function NotFound({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation(["parties", "common"]);
  return (
    <div className="flex flex-col items-center gap-3 py-16 text-center">
      <p className="text-headline text-neutral-900">{t("parties:statement.notFound")}</p>
      <Button variant="outline" onClick={onDone}>
        {t("parties:statement.backToKhata")}
      </Button>
    </div>
  );
}

function Statement({ party, onDone }: { party: PartyWithBalance; onDone: () => void }) {
  const { t } = useTranslation(["parties", "common"]);
  const toast = useToast();
  const showError = useErrorToast();
  const shop = usePrintBusiness();
  const [range, setRange] = React.useState(() => wholeKhata(party));
  const [sending, setSending] = React.useState(false);
  const statementQuery = useQuery({
    queryKey: ["parties", "statement", party.id, range.start, range.end],
    queryFn: () => window.api.getPartyStatement(party.id, range.start, range.end),
  });
  const fileName = `Statement-${party.name.replace(/[^\p{L}\p{N}]+/gu, "-")}-${formatDateLabel(Date.now()).replace(/\s+/g, "-")}.pdf`;

  /** wa.me can't carry a file: save the PDF, then open the chat so the user attaches it. */
  async function sendOnWhatsApp(closing: number) {
    setSending(true);
    try {
      const path = await window.api.savePdf(fileName);
      if (!path) return; // save dialog cancelled
      const message = [
        t("parties:reminder.greeting", { name: party.name }),
        t("parties:statement.whatsappMessage", {
          shop: shop.name,
          from: formatDateLabel(range.start),
          to: formatDateLabel(range.end - 1),
        }),
        closing > 0 ? t("parties:reminder.balance", { shop: shop.name, amount: formatMoney(closing) }) : null,
        closing > 0 && shop.paymentDetails ? t("parties:reminder.howToPay", { details: shop.paymentDetails }) : null,
      ]
        .filter(Boolean)
        .join("\n");
      await window.api.openExternal(whatsAppUrl(message, party.phone));
      toast.success(t("parties:statement.attachPdf"), { description: path });
    } catch (e) {
      showError(e, t("parties:reminder.whatsappFailed"));
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <DateRangeFields range={range} onChange={setRange} className="mx-auto flex w-full max-w-2xl items-end gap-3 print:hidden" />
      <QueryView query={statementQuery} loading={DOCUMENT_SKELETON}>
        {(statement) => (
          <DocumentShell
            fileName={fileName}
            onDone={onDone}
            actions={
              <Button variant="success" isLoading={sending} onClick={() => void sendOnWhatsApp(statement.closingBalance)}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {t("parties:statement.sendWhatsApp")}
              </Button>
            }
          >
            <StatementView party={party} range={range} statement={statement} />
          </DocumentShell>
        )}
      </QueryView>
    </div>
  );
}

/** Who owes whom, in words that read the same on paper (no colour). */
export function balanceLine(t: (key: string, o?: Record<string, unknown>) => string, paisa: number) {
  if (paisa === 0) return t("parties:settled");
  return t(paisa > 0 ? "parties:statement.theyOwe" : "parties:statement.youOwe", { amount: formatMoney(Math.abs(paisa)) });
}

/** What the shop gave (credit, + rows) and got (payments, − rows) over a statement's rows. */
export function statementTotals(rows: readonly { amountDelta: number }[]) {
  return rows.reduce(
    (sum, r) => (r.amountDelta > 0 ? { ...sum, gave: sum.gave + r.amountDelta } : { ...sum, got: sum.got - r.amountDelta }),
    { gave: 0, got: 0 },
  );
}

export function StatementView({
  party,
  range,
  statement,
}: {
  party: PartyWithBalance;
  range: DateRange;
  statement: PartyStatementResult;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const { gave, got } = statementTotals(statement.rows);
  const cell = "py-2 text-end tabular-nums";

  return (
    <div className="flex flex-col gap-6 p-10 text-body text-neutral-900">
      <style>{"@page { size: A4; margin: 16mm; }"}</style>
      <DocumentHeader>
        <p className="text-headline text-neutral-900">{t("parties:statement.heading")}</p>
        <p className="text-caption text-neutral-500">
          {t("parties:statement.period", { from: formatDateLabel(range.start), to: formatDateLabel(range.end - 1) })}
        </p>
      </DocumentHeader>

      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="text-caption font-medium uppercase text-neutral-500">{t("parties:statement.for")}</p>
          <p className="text-body font-medium">{party.name}</p>
          {party.phone && <p className="text-caption text-neutral-600">{party.phone}</p>}
          {party.taxId && <p className="text-caption text-neutral-600">{t("parties:statement.taxId", { value: party.taxId })}</p>}
          {party.address && (
            <p dir="auto" className="text-caption text-neutral-600">
              {party.address}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-body">
          <dt className="text-neutral-500">{t("parties:statement.opening")}</dt>
          <dd className="text-end tabular-nums">{balanceLine(t, statement.openingBalance)}</dd>
          <dt className="text-neutral-500">{t("parties:youGave")}</dt>
          <dd className="text-end tabular-nums">{formatMoney(gave)}</dd>
          <dt className="text-neutral-500">{t("parties:youGot")}</dt>
          <dd className="text-end tabular-nums">{formatMoney(got)}</dd>
          <dt className="border-t border-neutral-300 pt-1 font-semibold">{t("parties:statement.closing")}</dt>
          <dd className="border-t border-neutral-300 pt-1 text-end font-semibold tabular-nums">
            {balanceLine(t, statement.closingBalance)}
          </dd>
        </dl>
      </div>

      <table className="w-full text-body">
        <thead className="[display:table-header-group]">
          <tr className="border-b border-neutral-300 text-caption text-neutral-500">
            <th className="py-2 text-start">{t("common:date")}</th>
            <th className="py-2 text-start">{t("parties:statement.details")}</th>
            <th className="py-2 text-end">{t("parties:youGave")}</th>
            <th className="py-2 text-end">{t("parties:youGot")}</th>
            <th className="py-2 text-end">{t("parties:ledger.balance")}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-b border-neutral-100 text-neutral-600">
            <td className="py-2">{formatDateLabel(range.start)}</td>
            <td className="py-2">{t("parties:statement.opening")}</td>
            <td />
            <td />
            <td className={cell}>{formatMoney(statement.openingBalance)}</td>
          </tr>
          {statement.rows.map((r) => (
            <tr key={r.id} className="border-b border-neutral-100 [break-inside:avoid]">
              <td className="py-2 whitespace-nowrap">{formatDateLabel(r.date)}</td>
              <td className="py-2">
                {ledgerTypeLabel(t, r)}
                {r.note && (
                  <span dir="auto" className="block text-caption text-neutral-500">
                    {r.note}
                  </span>
                )}
              </td>
              <td className={cell}>{r.amountDelta > 0 ? formatMoney(r.amountDelta) : ""}</td>
              <td className={cell}>{r.amountDelta < 0 ? formatMoney(-r.amountDelta) : ""}</td>
              <td className={cell}>{formatMoney(r.runningBalance)}</td>
            </tr>
          ))}
          {statement.rows.length > 0 && (
            <tr className="border-t-2 border-neutral-300 font-semibold [break-inside:avoid]">
              <td className="py-2" colSpan={2}>
                {t("common:total")}
              </td>
              <td className={cell}>{formatMoney(gave)}</td>
              <td className={cell}>{formatMoney(got)}</td>
              <td className={cell}>{formatMoney(statement.closingBalance)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {statement.rows.length === 0 && (
        <p className="text-center text-caption text-neutral-500">{t("parties:statement.noEntries")}</p>
      )}

      {statement.closingBalance > 0 && <PaymentDetailsBlock />}

      <p className="border-t border-neutral-200 pt-3 text-caption text-neutral-500">
        {t("parties:statement.footer", { date: formatDateLabel(Date.now()) })}
      </p>
    </div>
  );
}
