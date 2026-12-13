import * as React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { BookOpen, Check, Pencil, Plus, Archive, ArchiveRestore, TriangleAlert, Trash2, Undo2 } from "lucide-react";
import { formatMoney, LEDGER_ACCOUNT_TYPES, toPaisa, type LedgerAccountType } from "@business-suite/types";
import { manualJournalSchema, saveLedgerAccountSchema } from "@business-suite/core/client";
import type { ChartAccount, GeneralLedgerLine, JournalEntryView } from "@business-suite/core";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  useToast,
  type DataTableColumn,
} from "@business-suite/ui";
import { ReportShell } from "../../../components/ReportShell";
import { AsOfDate, ChoiceFilter } from "../../../components/ListToolbar";
import { ToggleGroup } from "../../../components/ToggleGroup";
import { downloadTable } from "../../../lib/spreadsheet";
import { csvMoney } from "../../../lib/csv";
import { dateInputValue, formatDateLabel, parseDateInputEnd, parseDateInputStart } from "../../../lib/date-range";
import { ipcErrorMessage } from "../../../lib/errors";
import { useErrorToast } from "../../../lib/use-error-toast";
import { PeriodControls, drCr, entryKindLabel, money, toPeriod } from "./BooksReportParts";
import { usePeriodChoice } from "./ColumnsReport";

/* The accountant tools (plans/research/accounting.md, step 7): on when the owner switches them on. */

const NS = ["accountant", "books", "cashBank", "common"];
const endOfToday = () => parseDateInputEnd(dateInputValue(Date.now()))! - 1;
const typeLabel = (t: TFunction, type: LedgerAccountType) => t(`accountant:types.${type}`);
const useChart = () =>
  useQuery({
    queryKey: ["books-chart"],
    queryFn: () => window.api.getChartOfAccounts(),
  });
const ledgerLink = (id: string) => `/reports/general-ledger?account=${encodeURIComponent(id)}`;
const debit = (paisa: number) => (paisa > 0 ? money(paisa) : null);
const credit = (paisa: number) => (paisa < 0 ? money(-paisa) : null);

/** Every account's balance on a day, debits against credits, and whether the books agree with the other records. */
export function TrialBalanceScreen() {
  const { t } = useTranslation(NS);
  const [asOf, setAsOf] = React.useState(endOfToday);
  const query = useQuery({
    queryKey: ["books-trial-balance", asOf],
    queryFn: () => window.api.getTrialBalance(asOf),
  });
  const check = useQuery({
    queryKey: ["books-check"],
    queryFn: () => window.api.checkBooks(),
  });
  const rows = query.data ?? [];
  const debits = rows.reduce((s, r) => s + Math.max(r.balance, 0), 0);
  const credits = rows.reduce((s, r) => s - Math.min(r.balance, 0), 0);
  return (
    <ReportShell
      title={t("trialBalance.title")}
      query={query}
      skeleton={{ cards: 0, columns: 4 }}
      filters={
        <AsOfDate
          label={t("trialBalance.asOf")}
          value={asOf}
          // The whole day counts: up to its last moment.
          onChange={(day) => setAsOf((parseDateInputEnd(dateInputValue(day)) ?? day) - 1)}
        />
      }
      onExport={(format) =>
        downloadTable(
          "trial-balance",
          [
            {
              header: t("trialBalance.account"),
              get: (r: (typeof rows)[number]) => r.name,
            },
            {
              header: t("trialBalance.type"),
              get: (r: (typeof rows)[number]) => typeLabel(t, r.type),
            },
            {
              header: t("trialBalance.debit"),
              get: (r: (typeof rows)[number]) => (r.balance > 0 ? csvMoney(r.balance) : ""),
            },
            {
              header: t("trialBalance.credit"),
              get: (r: (typeof rows)[number]) => (r.balance < 0 ? csvMoney(-r.balance) : ""),
            },
          ],
          rows,
          format,
        )
      }
    >
      {query.data && (
        <div className="flex flex-col gap-4">
          <BooksStatus balanced={debits === credits} off={Math.abs(debits - credits)} problems={check.data} />
          {rows.length === 0 ? (
            <EmptyState icon={BookOpen} title={t("trialBalance.empty")} description={t("emptyHint")} />
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-body">
                <caption className="sr-only">{t("trialBalance.title")}</caption>
                <thead>
                  <tr className="border-b border-neutral-200 text-caption uppercase text-neutral-500">
                    <th className="px-4 py-3 text-start font-medium">{t("trialBalance.account")}</th>
                    <th className="px-4 py-3 text-start font-medium">{t("trialBalance.type")}</th>
                    <th className="px-4 py-3 text-end font-medium">{t("trialBalance.debit")}</th>
                    <th className="px-4 py-3 text-end font-medium">{t("trialBalance.credit")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.ledgerAccountId} className="border-b border-neutral-100">
                      <td className="px-4 py-2">
                        <Link className="text-accent-700 hover:underline" to={ledgerLink(r.ledgerAccountId)} dir="auto">
                          {r.name}
                        </Link>
                      </td>
                      <td className="px-4 py-2 text-neutral-600">{typeLabel(t, r.type)}</td>
                      <td className="px-4 py-2 text-end">{debit(r.balance)}</td>
                      <td className="px-4 py-2 text-end">{credit(r.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <td className="px-4 py-3" colSpan={2}>
                      {t("trialBalance.total")}
                    </td>
                    <td className="px-4 py-3 text-end">{money(debits)}</td>
                    <td className="px-4 py-3 text-end">{money(credits)}</td>
                  </tr>
                </tfoot>
              </table>
            </Card>
          )}
        </div>
      )}
    </ReportShell>
  );
}

/** Debits = credits, and the books agree with the khata, Cash & Bank and stock (or what differs). */
function BooksStatus({ balanced, off, problems }: { balanced: boolean; off: number; problems?: string[] }) {
  const { t } = useTranslation("accountant");
  const line = (ok: boolean, text: React.ReactNode) => (
    <p className={ok ? "flex items-start gap-2 text-success-700" : "flex items-start gap-2 text-warning-700"} role="status">
      {ok ? (
        <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      ) : (
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      )}
      <span>{text}</span>
    </p>
  );
  return (
    <div className="flex flex-col gap-1 text-body">
      {line(balanced, balanced ? t("trialBalance.balanced") : t("trialBalance.unbalanced", { amount: formatMoney(off) }))}
      {problems &&
        line(
          problems.length === 0,
          problems.length === 0 ? (
            t("trialBalance.agree")
          ) : (
            <>
              {t("trialBalance.disagree")}
              <ul className="list-disc ps-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          ),
        )}
    </div>
  );
}

/** One account's entries in a period, with its balance at the start, after each line and at the end. */
export function GeneralLedgerScreen() {
  const { t } = useTranslation(NS);
  const [params, setParams] = useSearchParams();
  const accountId = params.get("account") ?? "";
  const chart = useChart();
  const [period, setPeriod] = usePeriodChoice();
  const range = toPeriod(period.range);
  const ledger = useQuery({
    queryKey: ["books-ledger", accountId, range],
    queryFn: () => window.api.getGeneralLedger({ ledgerAccountId: accountId, ...range }),
    enabled: !!accountId,
  });
  const account = chart.data?.find((a) => a.id === accountId);
  const columns: (DataTableColumn<GeneralLedgerLine> & {
    csv: (l: GeneralLedgerLine) => unknown;
  })[] = [
    {
      key: "date",
      header: t("ledger.date"),
      render: (l) => formatDateLabel(l.date),
      csv: (l) => formatDateLabel(l.date),
    },
    {
      key: "what",
      header: t("ledger.what"),
      render: (l) => (
        <span>
          {entryKindLabel(t, l)}
          {l.reversal && <UndoneBadge />}
        </span>
      ),
      csv: (l) => [entryKindLabel(t, l), l.reversal ? t("journal.undone") : null].filter(Boolean).join(" · "),
    },
    {
      key: "number",
      header: t("ledger.number"),
      render: (l) => l.number ?? "—",
      csv: (l) => l.number ?? "",
    },
    {
      key: "party",
      header: t("ledger.party"),
      render: (l) => <span dir="auto">{l.partyName ?? "—"}</span>,
      csv: (l) => l.partyName ?? "",
    },
    {
      key: "note",
      header: t("ledger.note"),
      render: (l) => <span dir="auto">{l.memo ?? ""}</span>,
      csv: (l) => l.memo ?? "",
    },
    {
      key: "debit",
      header: t("ledger.debit"),
      align: "end",
      render: (l) => debit(l.amount),
      csv: (l) => (l.amount > 0 ? csvMoney(l.amount) : ""),
    },
    {
      key: "credit",
      header: t("ledger.credit"),
      align: "end",
      render: (l) => credit(l.amount),
      csv: (l) => (l.amount < 0 ? csvMoney(-l.amount) : ""),
    },
    {
      key: "balance",
      header: t("ledger.balance"),
      align: "end",
      render: (l) => (
        <span dir="ltr" className="tabular-nums">
          {drCr(t, l.balance)}
        </span>
      ),
      csv: (l) => drCr(t, l.balance),
    },
  ];
  return (
    <ReportShell
      title={account ? `${t("ledger.title")}: ${account.name}` : t("ledger.title")}
      query={accountId ? ledger : chart}
      skeleton={{ cards: 0, columns: columns.length }}
      filters={
        <>
          <ChoiceFilter
            label={t("ledger.account")}
            placeholder={t("ledger.choose")}
            icon={BookOpen}
            value={accountId}
            onChange={(id) => setParams({ account: id }, { replace: true })}
            options={(chart.data ?? []).map((a) => ({
              value: a.id,
              label: `${a.name} · ${typeLabel(t, a.type)}`,
            }))}
          />
          <PeriodControls value={period} onChange={setPeriod} columns={false} />
        </>
      }
      onExport={
        ledger.data
          ? (format) =>
              downloadTable(
                "general-ledger",
                columns.map((c) => ({ header: c.header, get: c.csv })),
                ledger.data!.lines,
                format,
              )
          : undefined
      }
    >
      {!accountId ? (
        <EmptyState icon={BookOpen} title={t("ledger.choose")} description={t("ledger.chooseHint")} />
      ) : (
        ledger.data && (
          <div className="flex flex-col gap-3">
            <BalanceLine label={t("ledger.opening")} paisa={ledger.data.opening} />
            {ledger.data.more && (
              <p className="text-caption text-neutral-600" role="status">
                {t("ledger.more", { count: ledger.data.lines.length })}
              </p>
            )}
            <DataTable<GeneralLedgerLine>
              rows={ledger.data.lines}
              getRowId={(l) => l.id}
              columns={columns}
              emptyState={<EmptyState icon={BookOpen} title={t("ledger.empty")} description={t("emptyHint")} />}
            />
            <BalanceLine label={t("ledger.closing")} paisa={ledger.data.closing} strong />
          </div>
        )
      )}
    </ReportShell>
  );
}

function BalanceLine({ label, paisa, strong }: { label: string; paisa: number; strong?: boolean }) {
  const { t } = useTranslation("accountant");
  return (
    <p className={strong ? "flex justify-between font-semibold text-neutral-900" : "flex justify-between text-neutral-700"}>
      <span>{label}</span>
      <span dir="ltr" className="tabular-nums">
        {drCr(t, paisa)}
      </span>
    </p>
  );
}

function UndoneBadge() {
  const { t } = useTranslation("accountant");
  return <span className="ms-2 rounded bg-neutral-100 px-1.5 py-0.5 text-caption text-neutral-700">{t("journal.undone")}</span>;
}

type JournalView = "all" | "afterClosing";

/** Every entry with its lines; manual entries are added and undone here. */
export function JournalScreen() {
  const { t } = useTranslation(NS);
  const [params, setParams] = useSearchParams();
  const view: JournalView = params.get("view") === "afterClosing" ? "afterClosing" : "all";
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const business = status?.business;
  const [period, setPeriod] = usePeriodChoice();
  const range = toPeriod(period.range);
  const query = useQuery({
    queryKey: ["books-journal", view, range],
    queryFn: () => window.api.getJournal(view === "afterClosing" ? { afterClosing: true } : range),
  });
  const [adding, setAdding] = React.useState(false);
  const [undoing, setUndoing] = React.useState<JournalEntryView | null>(null);
  const describe = (e: JournalEntryView) => [entryKindLabel(t, e), e.number, e.partyName, e.memo].filter(Boolean).join(" · ");

  return (
    <ReportShell
      title={t("journal.title")}
      query={query}
      skeleton={{ cards: 0, columns: 5 }}
      filters={view === "all" && <PeriodControls value={period} onChange={setPeriod} columns={false} />}
      actions={
        business?.accountantTools && (
          <Button size="sm" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("journal.newEntry")}
          </Button>
        )
      }
      toolbar={
        business?.booksClosedThrough != null && (
          <ToggleGroup
            label={t("journal.view")}
            value={view}
            onChange={(v) => setParams(v === "all" ? {} : { view: v }, { replace: true })}
            options={(["all", "afterClosing"] as const).map((v) => ({
              value: v,
              label: t(`journal.${v}`),
            }))}
          />
        )
      }
      onExport={(format) =>
        query.data &&
        downloadTable(
          "journal",
          [
            {
              header: t("ledger.date"),
              get: (r: JournalRow) => formatDateLabel(r.entry.date),
            },
            {
              header: t("ledger.what"),
              get: (r: JournalRow) => describe(r.entry) + (r.entry.reversal ? ` · ${t("journal.undone")}` : ""),
            },
            {
              header: t("journal.account"),
              get: (r: JournalRow) => r.line.name,
            },
            {
              header: t("ledger.debit"),
              get: (r: JournalRow) => (r.line.amount > 0 ? csvMoney(r.line.amount) : ""),
            },
            {
              header: t("ledger.credit"),
              get: (r: JournalRow) => (r.line.amount < 0 ? csvMoney(-r.line.amount) : ""),
            },
          ],
          query.data.entries.flatMap((entry) => entry.lines.map((line) => ({ entry, line }))),
          format,
        )
      }
    >
      {query.data && (
        <div className="flex flex-col gap-3">
          {query.data.more && (
            <p className="text-caption text-neutral-600" role="status">
              {t("journal.more", { count: query.data.entries.length })}
            </p>
          )}
          {query.data.entries.length === 0 ? (
            <EmptyState icon={BookOpen} title={t("journal.empty")} description={t("emptyHint")} />
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-body">
                <caption className="sr-only">{t("journal.title")}</caption>
                <thead>
                  <tr className="border-b border-neutral-200 text-caption uppercase text-neutral-500">
                    <th className="px-4 py-3 text-start font-medium">{t("ledger.date")}</th>
                    <th className="px-4 py-3 text-start font-medium">{t("ledger.what")}</th>
                    <th className="px-4 py-3 text-start font-medium">{t("journal.account")}</th>
                    <th className="px-4 py-3 text-end font-medium">{t("ledger.debit")}</th>
                    <th className="px-4 py-3 text-end font-medium">{t("ledger.credit")}</th>
                  </tr>
                </thead>
                {query.data.entries.map((e) => (
                  <tbody key={e.entryId} className="border-b border-neutral-200">
                    {e.lines.map((l, i) => (
                      <tr key={`${l.ledgerAccountId}:${i}`}>
                        {i === 0 && (
                          <>
                            <td rowSpan={e.lines.length} className="px-4 py-2 align-top text-neutral-700">
                              {formatDateLabel(e.date)}
                            </td>
                            <td rowSpan={e.lines.length} className="px-4 py-2 align-top">
                              <span dir="auto">{describe(e)}</span>
                              {e.reversal && <UndoneBadge />}
                              {e.canUndo && business?.accountantTools && (
                                <Button variant="ghost" size="sm" className="ms-2" onClick={() => setUndoing(e)}>
                                  <Undo2 className="h-4 w-4" aria-hidden="true" />
                                  {t("journal.undo")}
                                </Button>
                              )}
                            </td>
                          </>
                        )}
                        <td className={l.amount < 0 ? "px-4 py-1.5 ps-10" : "px-4 py-1.5"} dir="auto">
                          {l.name}
                        </td>
                        <td className="px-4 py-1.5 text-end">{debit(l.amount)}</td>
                        <td className="px-4 py-1.5 text-end">{credit(l.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </Card>
          )}
        </div>
      )}
      {adding && <ManualEntryModal onClose={() => setAdding(false)} />}
      <UndoEntryDialog entry={undoing} onClose={() => setUndoing(null)} />
    </ReportShell>
  );
}

type JournalRow = {
  entry: JournalEntryView;
  line: JournalEntryView["lines"][number];
};

/** After anything changes the books: every accountant report reloads. */
function useBooksChanged() {
  const queryClient = useQueryClient();
  return () => {
    for (const key of ["books-journal", "books-chart", "books-ledger", "books-trial-balance", "books-check"])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };
}

type LineDraft = {
  key: number;
  ledgerAccountId: string;
  debit: string;
  credit: string;
};
let lineKey = 0;
const blankLine = (): LineDraft => ({
  key: ++lineKey,
  ledgerAccountId: "",
  debit: "",
  credit: "",
});

/** A manual entry: date, note and lines; Save once debits equal credits. */
function ManualEntryModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation(NS);
  const toast = useToast();
  const changed = useBooksChanged();
  const chart = useChart();
  const [day, setDay] = React.useState(() => dateInputValue(Date.now()));
  const [note, setNote] = React.useState("");
  const [lines, setLines] = React.useState<LineDraft[]>(() => [blankLine(), blankLine()]);
  const [error, setError] = React.useState<string | null>(null);
  const options = (chart.data ?? [])
    .filter((a) => a.manual)
    .map((a) => ({
      value: a.id,
      label: `${a.name} · ${typeLabel(t, a.type)}`,
    }));
  const amount = (v: string) => (v.trim() === "" ? 0 : Number(v));
  const debits = lines.reduce((s, l) => s + toPaisa(amount(l.debit) || 0), 0);
  const credits = lines.reduce((s, l) => s + toPaisa(amount(l.credit) || 0), 0);
  const edit = (key: number, patch: Partial<LineDraft>) =>
    setLines((all) => all.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = useMutation({
    mutationFn: async () => {
      const today = dateInputValue(Date.now());
      const input = {
        date: day === today ? Date.now() : (parseDateInputStart(day) ?? NaN),
        note,
        lines: lines.map((l) => ({
          ledgerAccountId: l.ledgerAccountId,
          debit: amount(l.debit),
          credit: amount(l.credit),
        })),
      };
      const parsed = manualJournalSchema.safeParse(input);
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
      return window.api.createManualJournal(parsed.data);
    },
    onSuccess: (journal) => {
      changed();
      toast.success(t("manual.saved", { number: journal.number }));
      onClose();
    },
    onError: (e) => setError(ipcErrorMessage(e)),
  });

  return (
    <Modal
      open
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title={t("manual.title")}
      description={t("manual.description")}
      className="max-w-3xl"
      footer={
        <div className="flex items-center justify-between gap-4">
          <span className={debits === credits ? "text-caption text-neutral-600" : "text-caption text-warning-700"} dir="ltr">
            {t("manual.totals")}: {formatMoney(debits)} / {formatMoney(credits)}
            {debits !== credits && ` · ${t("manual.difference", { amount: formatMoney(Math.abs(debits - credits)) })}`}
          </span>
          <Button onClick={() => save.mutate()} isLoading={save.isPending} disabled={debits === 0 || debits !== credits}>
            {t("manual.save")}
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[12rem_1fr]">
          <Input type="date" label={t("manual.date")} value={day} onChange={(e) => setDay(e.target.value)} />
          <Input label={t("manual.note")} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex flex-col gap-2">
          {lines.map((l, i) => (
            <div key={l.key} className="grid grid-cols-[1fr_8rem_8rem_2.5rem] items-end gap-2">
              <Select
                label={i === 0 ? t("manual.account") : undefined}
                aria-label={t("manual.account")}
                placeholder={t("ledger.choose")}
                value={l.ledgerAccountId}
                onValueChange={(id) => edit(l.key, { ledgerAccountId: id })}
                options={options}
              />
              <Input
                label={i === 0 ? t("manual.debit") : undefined}
                aria-label={t("manual.debit")}
                inputMode="decimal"
                value={l.debit}
                onChange={(e) =>
                  edit(l.key, {
                    debit: e.target.value,
                    credit: e.target.value ? "" : l.credit,
                  })
                }
              />
              <Input
                label={i === 0 ? t("manual.credit") : undefined}
                aria-label={t("manual.credit")}
                inputMode="decimal"
                value={l.credit}
                onChange={(e) =>
                  edit(l.key, {
                    credit: e.target.value,
                    debit: e.target.value ? "" : l.debit,
                  })
                }
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={t("manual.removeLine", { n: i + 1 })}
                disabled={lines.length <= 2}
                onClick={() => setLines((all) => all.filter((x) => x.key !== l.key))}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => setLines((all) => [...all, blankLine()])}
            disabled={lines.length >= 50}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("manual.addLine")}
          </Button>
        </div>
        {error && (
          <p className="text-body text-danger-600" role="alert">
            {error}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function UndoEntryDialog({ entry, onClose }: { entry: JournalEntryView | null; onClose: () => void }) {
  const { t } = useTranslation(NS);
  const toast = useToast();
  const changed = useBooksChanged();
  const [reason, setReason] = React.useState("");
  const undo = useMutation({
    mutationFn: () => window.api.voidManualJournal({ id: entry!.refId!, reason }),
    onSuccess: () => {
      changed();
      toast.success(t("journal.undoneToast"));
      close();
    },
  });
  const close = () => {
    setReason("");
    undo.reset();
    onClose();
  };
  return (
    <ConfirmDialog
      open={!!entry}
      onOpenChange={(o) => !o && close()}
      title={t("journal.undoTitle", { number: entry?.number ?? "" })}
      description={t("journal.undoDescription")}
      confirmLabel={t("journal.undoConfirm")}
      onConfirm={() => undo.mutate()}
      isLoading={undo.isPending}
      error={undo.error ? ipcErrorMessage(undo.error) : null}
    >
      <Input label={t("journal.undoReason")} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />
    </ConfirmDialog>
  );
}

/** Every account with its balance; add, rename, archive and restore the owner's own. */
export function ChartOfAccountsScreen() {
  const { t } = useTranslation(NS);
  const query = useChart();
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const tools = status?.business.accountantTools ?? false;
  const [editing, setEditing] = React.useState<ChartAccount | "new" | null>(null);
  const [archiving, setArchiving] = React.useState<ChartAccount | null>(null);
  const toast = useToast();
  const showError = useErrorToast();
  const changed = useBooksChanged();
  const restore = useMutation({
    mutationFn: (a: ChartAccount) => window.api.restoreLedgerAccount(a.id),
    onSuccess: (a) => {
      changed();
      toast.success(t("chart.restoredToast", { name: a.name }));
    },
    onError: (e) => showError(e),
  });
  const kind = (a: ChartAccount) =>
    [
      a.own ? t("chart.yours") : t("chart.app"),
      a.archived ? t("chart.archived") : null,
      !a.manual && !a.archived ? t("chart.documents") : null,
    ]
      .filter(Boolean)
      .join(" · ");
  const columns: (DataTableColumn<ChartAccount> & {
    csv: (a: ChartAccount) => unknown;
  })[] = [
    {
      key: "name",
      header: t("chart.name"),
      render: (a) => (
        <Link className="text-accent-700 hover:underline" to={ledgerLink(a.id)} dir="auto">
          {a.name}
        </Link>
      ),
      csv: (a) => a.name,
    },
    {
      key: "type",
      header: t("chart.type"),
      render: (a) => typeLabel(t, a.type),
      csv: (a) => typeLabel(t, a.type),
    },
    {
      key: "kind",
      header: t("chart.kind"),
      render: (a) => <span className="text-neutral-600">{kind(a)}</span>,
      csv: kind,
    },
    {
      key: "balance",
      header: t("chart.balance"),
      align: "end",
      render: (a) => (
        <span dir="ltr" className="tabular-nums">
          {drCr(t, a.balance)}
        </span>
      ),
      csv: (a) => drCr(t, a.balance),
    },
    {
      key: "actions",
      header: "",
      align: "end",
      render: (a) =>
        tools &&
        a.own &&
        (a.archived ? (
          <span className="flex justify-end">
            <Button variant="ghost" size="sm" disabled={restore.isPending} onClick={() => restore.mutate(a)}>
              <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
              {t("chart.restore")}
            </Button>
          </span>
        ) : (
          <span className="flex justify-end gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditing(a)} aria-label={`${t("chart.edit")} ${a.name}`}>
              <Pencil className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setArchiving(a)} aria-label={`${t("chart.archive")} ${a.name}`}>
              <Archive className="h-4 w-4" aria-hidden="true" />
            </Button>
          </span>
        )),
      csv: () => "",
    },
  ];
  return (
    <ReportShell
      title={t("chart.title")}
      query={query}
      skeleton={{ cards: 0, columns: 4 }}
      actions={
        tools && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("chart.add")}
          </Button>
        )
      }
      onExport={(format) =>
        query.data &&
        downloadTable(
          "chart-of-accounts",
          columns.filter((c) => c.key !== "actions").map((c) => ({ header: c.header, get: c.csv })),
          query.data,
          format,
        )
      }
    >
      {query.data && <DataTable<ChartAccount> rows={query.data} getRowId={(a) => a.id} columns={columns} />}
      {editing && <AccountModal account={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ArchiveAccountDialog account={archiving} onClose={() => setArchiving(null)} />
    </ReportShell>
  );
}

function AccountModal({ account, onClose }: { account: ChartAccount | null; onClose: () => void }) {
  const { t } = useTranslation(NS);
  const toast = useToast();
  const changed = useBooksChanged();
  const [name, setName] = React.useState(account?.name ?? "");
  const [type, setType] = React.useState<LedgerAccountType>(account?.type ?? "expense");
  const save = useMutation({
    mutationFn: async () => {
      const parsed = saveLedgerAccountSchema.safeParse({
        id: account?.id,
        name,
        type,
      });
      if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
      return window.api.saveLedgerAccount(parsed.data);
    },
    onSuccess: () => {
      changed();
      toast.success(t("chart.saved"));
      onClose();
    },
  });
  return (
    <Modal
      open
      onOpenChange={(o) => !o && !save.isPending && onClose()}
      title={account ? t("chart.editTitle") : t("chart.addTitle")}
      footer={
        <div className="flex justify-end">
          <Button onClick={() => save.mutate()} isLoading={save.isPending}>
            {t("common:save")}
          </Button>
        </div>
      }
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Input label={t("chart.name")} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <Select
          label={t("chart.type")}
          hint={account?.used ? t("chart.typeLocked") : undefined}
          disabled={account?.used}
          value={type}
          onValueChange={(v) => setType(v as LedgerAccountType)}
          options={LEDGER_ACCOUNT_TYPES.map((v) => ({
            value: v,
            label: typeLabel(t, v),
          }))}
        />
        {save.error && (
          <p className="text-body text-danger-600" role="alert">
            {ipcErrorMessage(save.error)}
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function ArchiveAccountDialog({ account, onClose }: { account: ChartAccount | null; onClose: () => void }) {
  const { t } = useTranslation(NS);
  const toast = useToast();
  const changed = useBooksChanged();
  const archive = useMutation({
    mutationFn: () => window.api.archiveLedgerAccount(account!.id),
    onSuccess: () => {
      changed();
      toast.success(t("chart.archivedToast"));
      onClose();
    },
  });
  return (
    <ConfirmDialog
      open={!!account}
      onOpenChange={(o) => {
        if (!o) {
          archive.reset();
          onClose();
        }
      }}
      title={t("chart.archiveTitle", { name: account?.name ?? "" })}
      description={t("chart.archiveDescription")}
      confirmLabel={t("chart.archive")}
      onConfirm={() => archive.mutate()}
      isLoading={archive.isPending}
      error={archive.error ? ipcErrorMessage(archive.error) : null}
    />
  );
}
