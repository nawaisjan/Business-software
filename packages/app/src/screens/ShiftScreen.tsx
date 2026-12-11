import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Clock, Play, Printer, ReceiptText } from "lucide-react";
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  Input,
  Modal,
  SkeletonRows,
  SummaryStat,
  SummaryStats,
  cn,
  useToast,
} from "@business-suite/ui";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";
import type { Shift } from "@business-suite/db";
import type { ShiftReportView } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { PageHeader } from "../components/PageHeader";
import { BranchFilter, useBranchView } from "../components/BranchFilter";
import { ReceiptPaper } from "../components/ReceiptView";
import { formatDateTimeLabel } from "../lib/date-range";
import { invalidateBusinessData } from "../lib/invalidate";
import { usePrint } from "../lib/printing";
import { ipcErrorMessage } from "../lib/errors";

/** Pakistani notes in a till, largest first; coins and anything else go in one rupee field. */
const NOTES = [5000, 1000, 500, 100, 50, 20, 10] as const;

/**
 * Till shifts (plans/research/shifts.md): count the float to start, a live X report while
 * open, a blind count to close, then the printable Z. Past Z reports stay reprintable.
 */
export function ShiftScreen() {
  const { t } = useTranslation("shifts");
  const [reportId, setReportId] = React.useState<string | null>(null);
  const current = useQuery({
    queryKey: ["shifts", "current"],
    queryFn: () => window.api.getCurrentShift(),
  });
  const [starting, setStarting] = React.useState(false);
  const [closing, setClosing] = React.useState(false);
  const shift = current.data?.shift;

  if (reportId) return <ShiftReportScreen shiftId={reportId} onDone={() => setReportId(null)} />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t("title")}
        actions={
          current.data &&
          (shift ? (
            <>
              <Button variant="outline" size="sm" onClick={() => setReportId(shift.id)}>
                <ReceiptText className="h-4 w-4" aria-hidden="true" />
                {t("open.printX")}
              </Button>
              {!closing && (
                <Button size="sm" onClick={() => setClosing(true)}>
                  {t("open.close")}
                </Button>
              )}
            </>
          ) : (
            <Button size="sm" onClick={() => setStarting(true)}>
              <Play className="h-4 w-4" aria-hidden="true" />
              {t("start.submit")}
            </Button>
          ))
        }
      />
      <QueryView query={current} loading={<SkeletonRows rows={3} columns={3} />}>
        {({ shift: open, drawerBalance }) =>
          open ? (
            <OpenShiftCard shift={open} closing={closing} onCloseDone={() => setClosing(false)} onShowReport={setReportId} />
          ) : (
            <>
              <EmptyState
                icon={Clock}
                title={t("start.none")}
                description={t("start.description")}
                action={<Button onClick={() => setStarting(true)}>{t("start.submit")}</Button>}
              />
              <StartShiftModal open={starting} drawerBalance={drawerBalance} onClose={() => setStarting(false)} />
            </>
          )
        }
      </QueryView>
      <ShiftHistory onOpen={setReportId} />
    </div>
  );
}

function useShiftSaved() {
  const queryClient = useQueryClient();
  return () => invalidateBusinessData(queryClient);
}

function StartShiftModal({ open, drawerBalance, onClose }: { open: boolean; drawerBalance: number; onClose: () => void }) {
  const { t } = useTranslation(["shifts", "common"]);
  const toast = useToast();
  const saved = useShiftSaved();
  const [counted, setCounted] = React.useState("");
  const difference = counted === "" ? 0 : toPaisa(Number(counted) || 0) - drawerBalance;

  const mutation = useMutation({
    mutationFn: () => window.api.openShift({ openingCounted: Number(counted) }),
    onSuccess: (shift) => {
      saved();
      toast.success(t("start.done", { amount: formatMoney(shift.openingCounted) }));
      onClose();
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={t("start.title")}
      description={t("start.description")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancelAction")}
          </Button>
          <Button
            type="submit"
            form="start-shift"
            disabled={counted === "" || Number(counted) < 0}
            isLoading={mutation.isPending}
          >
            {t("start.submit")}
          </Button>
        </>
      }
    >
      <form
        id="start-shift"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (counted !== "" && !mutation.isPending) mutation.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label={t("start.counted")}
          required
          type="number"
          min={0}
          step="any"
          autoFocus
          value={counted}
          onChange={(e) => setCounted(e.target.value)}
        />
        <p className="text-caption text-neutral-500">
          {t("start.books", { amount: formatMoney(drawerBalance) })}
          {difference !== 0 && (
            <span className="text-warning-700">
              {" "}
              {t("start.difference", {
                amount: formatMoney(Math.abs(difference)),
              })}
            </span>
          )}
        </p>
        {mutation.error && (
          <p role="alert" className="text-caption text-danger-600">
            {ipcErrorMessage(mutation.error)}
          </p>
        )}
      </form>
    </Modal>
  );
}

function OpenShiftCard({
  shift,
  closing,
  onCloseDone,
  onShowReport,
}: {
  shift: Shift;
  /** "Close shift" in the header shows the count form here. */
  closing: boolean;
  onCloseDone: () => void;
  onShowReport: (shiftId: string) => void;
}) {
  const { t } = useTranslation("shifts");
  const report = useQuery({
    queryKey: ["shifts", "report", shift.id],
    queryFn: () => window.api.getShiftReport(shift.id),
  });

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-headline text-neutral-900">
              <span className="h-2 w-2 rounded-full bg-success-500" aria-hidden="true" />
              {t("open.since", { time: formatDateTimeLabel(shift.openedAt) })}
            </h2>
            <p className="mt-1 text-body text-neutral-600">{t("open.by", { name: shift.openedByName ?? t("unknownUser") })}</p>
          </div>
        </div>
        <QueryView query={report} loading={<SkeletonRows rows={1} columns={3} />}>
          {(r) => (
            <SummaryStats>
              <SummaryStat label={t("open.sales")} value={r.sales.count} />
              <SummaryStat label={t("open.net")} value={formatMoney(r.sales.net)} />
              {r.expectedCash != null && <SummaryStat label={t("open.expected")} value={formatMoney(r.expectedCash)} />}
            </SummaryStats>
          )}
        </QueryView>
      </Card>
      {closing && (
        <CloseShiftCard
          shiftId={shift.id}
          onCancel={onCloseDone}
          onClosed={() => {
            onCloseDone();
            onShowReport(shift.id);
          }}
        />
      )}
    </div>
  );
}

function CloseShiftCard({ shiftId, onCancel, onClosed }: { shiftId: string; onCancel: () => void; onClosed: () => void }) {
  const { t } = useTranslation(["shifts", "common"]);
  const toast = useToast();
  const saved = useShiftSaved();
  const [notes, setNotes] = React.useState<Record<number, string>>({});
  const [coins, setCoins] = React.useState("");
  const [counted, setCounted] = React.useState("");
  const [note, setNote] = React.useState("");
  const [confirming, setConfirming] = React.useState(false);

  // The counter fills "Cash counted"; typing a total there directly also works.
  function recount(nextNotes: Record<number, string>, nextCoins: string) {
    setNotes(nextNotes);
    setCoins(nextCoins);
    const paisa = NOTES.reduce((s, n) => s + toPaisa(n * (Number(nextNotes[n]) || 0)), 0) + toPaisa(Number(nextCoins) || 0);
    setCounted(String(toRupees(paisa)));
  }

  const mutation = useMutation({
    mutationFn: () =>
      window.api.closeShift({
        shiftId,
        closingCounted: Number(counted),
        note: note.trim() || undefined,
      }),
    onSuccess: () => {
      saved();
      toast.success(t("close.done"));
      setConfirming(false);
      onClosed();
    },
  });
  const valid = counted !== "" && Number(counted) >= 0;

  return (
    <Card>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) setConfirming(true);
        }}
        className="flex flex-col gap-5"
      >
        <div>
          <h2 className="text-headline text-neutral-900">{t("close.title")}</h2>
          <p className="mt-1 text-body text-neutral-600">{t("close.description")}</p>
        </div>
        <fieldset>
          <legend className="mb-2 text-body font-medium text-neutral-800">{t("close.notes")}</legend>
          <div className="grid max-w-3xl grid-cols-2 gap-3 md:grid-cols-4">
            {NOTES.map((n) => (
              <Input
                key={n}
                label={t("close.noteRow", { note: n.toLocaleString("en-PK") })}
                type="number"
                min={0}
                step={1}
                value={notes[n] ?? ""}
                onChange={(e) => recount({ ...notes, [n]: e.target.value }, coins)}
              />
            ))}
            <Input
              label={t("close.coins")}
              type="number"
              min={0}
              step="any"
              value={coins}
              onChange={(e) => recount(notes, e.target.value)}
            />
          </div>
        </fieldset>
        <div className="grid max-w-3xl grid-cols-1 gap-4 md:grid-cols-2">
          <Input
            label={t("close.counted")}
            required
            type="number"
            min={0}
            step="any"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
          />
          <Input
            label={t("close.note")}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("close.notePlaceholder")}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t("common:cancelAction")}
          </Button>
          <Button type="submit" disabled={!valid}>
            {t("close.submit")}
          </Button>
        </div>
      </form>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          setConfirming(open);
          if (!open) mutation.reset();
        }}
        tone="default"
        title={t("close.confirmTitle", {
          amount: formatMoney(toPaisa(Number(counted) || 0)),
        })}
        description={t("close.confirmBody")}
        confirmLabel={t("close.submit")}
        cancelLabel={t("common:cancelAction")}
        onConfirm={() => mutation.mutate()}
        isLoading={mutation.isPending}
        error={mutation.error ? ipcErrorMessage(mutation.error) : null}
      />
    </Card>
  );
}

function ShiftHistory({ onOpen }: { onOpen: (shiftId: string) => void }) {
  const { t } = useTranslation("shifts");
  const { branchId } = useBranchView();
  const query = useQuery({
    queryKey: ["shifts", "history", branchId],
    queryFn: () => window.api.listShifts(branchId),
  });
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-headline text-neutral-900">{t("history.title")}</h2>
        <BranchFilter />
      </div>
      <QueryView query={query} loading={<SkeletonRows rows={4} columns={5} />}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState icon={Clock} title={t("history.emptyTitle")} description={t("history.emptyDescription")} />
          ) : (
            <DataTable<Shift>
              rows={rows}
              getRowId={(r) => r.id}
              onRowClick={(r) => onOpen(r.id)}
              columns={[
                {
                  key: "opened",
                  header: t("history.opened"),
                  render: (r) => formatDateTimeLabel(r.openedAt),
                },
                {
                  key: "closed",
                  header: t("history.closed"),
                  render: (r) => (r.closedAt ? formatDateTimeLabel(r.closedAt) : "—"),
                },
                {
                  key: "closedBy",
                  header: t("history.closedBy"),
                  render: (r) => r.closedByName ?? "—",
                },
                {
                  key: "counted",
                  header: t("history.counted"),
                  align: "end",
                  render: (r) => formatMoney(r.closingCounted ?? 0),
                },
                {
                  key: "difference",
                  header: t("history.difference"),
                  align: "end",
                  render: (r) => <Difference amount={r.difference ?? 0} />,
                },
              ]}
            />
          )
        }
      </QueryView>
    </section>
  );
}

/** Short in red, over in amber, exact in green. */
function Difference({ amount }: { amount: number }) {
  const { t } = useTranslation("shifts");
  if (amount === 0) return <span className="text-success-700">{t("report.exact")}</span>;
  return (
    <span className={cn("tabular-nums", amount < 0 ? "text-danger-600" : "text-warning-700")}>
      {t(amount < 0 ? "report.short" : "report.over")} {formatMoney(Math.abs(amount))}
    </span>
  );
}

/** X (open) or Z (closed) report on receipt paper, with Print. */
function ShiftReportScreen({ shiftId, onDone }: { shiftId: string; onDone: () => void }) {
  const { t } = useTranslation(["shifts", "common"]);
  const report = useQuery({
    queryKey: ["shifts", "report", shiftId],
    queryFn: () => window.api.getShiftReport(shiftId),
  });
  const { data: status } = useQuery({
    queryKey: ["onboarding-status"],
    queryFn: () => window.api.getOnboardingStatus(),
  });
  const print = usePrint();
  const paperRef = React.useRef<HTMLDivElement>(null);

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex w-full max-w-md justify-end gap-2 print:hidden">
        <Button variant="outline" onClick={onDone}>
          <Check className="h-4 w-4" aria-hidden="true" />
          {t("common:done")}
        </Button>
        <Button onClick={() => void print(paperRef.current, "receipt", 1)} disabled={!report.data}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t("common:print")}
        </Button>
      </div>
      <QueryView query={report} loading={<SkeletonRows rows={8} columns={2} className="w-full max-w-md" />}>
        {(r) => (
          <div className="w-full max-w-md rounded-lg border border-neutral-200 shadow-sm print:border-0 print:shadow-none">
            <ShiftReportPaper ref={paperRef} report={r} printerType={status?.business.printerPreference ?? "a4"} />
          </div>
        )}
      </QueryView>
    </div>
  );
}

const ShiftReportPaper = React.forwardRef<HTMLDivElement, { report: ShiftReportView; printerType: "thermal" | "a4" }>(
  function ShiftReportPaper({ report, printerType }, ref) {
    const { t } = useTranslation("shifts");
    const { shift, sales } = report;
    const who = (name: string | null) => name ?? t("unknownUser");

    return (
      <ReceiptPaper
        ref={ref}
        printerType={printerType}
        meta={
          <>
            <p className="mt-1 text-body font-medium">{t(report.isOpen ? "report.x" : "report.z")}</p>
            <p className="text-caption text-neutral-500">
              {t("report.opened", {
                time: formatDateTimeLabel(shift.openedAt),
                name: who(shift.openedByName),
              })}
            </p>
            {shift.closedAt && (
              <p className="text-caption text-neutral-500">
                {t("report.closed", {
                  time: formatDateTimeLabel(shift.closedAt),
                  name: who(shift.closedByName),
                })}
              </p>
            )}
          </>
        }
      >
        <ReportSection title={t("report.salesSection")}>
          <ReportRow label={t("report.bills")} value={sales.count} />
          <ReportRow label={t("report.gross")} value={formatMoney(sales.gross)} />
          <ReportRow label={t("report.returns")} value={formatMoney(sales.returns)} />
          <ReportRow label={t("report.net")} value={formatMoney(sales.net)} strong />
          <ReportRow label={t("report.voided")} value={sales.voided} />
        </ReportSection>

        <ReportSection title={t("report.receivedSection")}>
          {report.receivedByAccount.length === 0 ? (
            <p className="text-caption text-neutral-500">{t("report.nothingReceived")}</p>
          ) : (
            report.receivedByAccount.map((a) => (
              <ReportRow key={a.accountName} label={a.accountName} value={formatMoney(a.amount)} />
            ))
          )}
        </ReportSection>

        <ReportSection title={t("report.drawerSection")} last>
          <ReportRow label={t("report.openingCash")} value={formatMoney(shift.openingCounted)} />
          {report.cashMovements.map((m) => (
            <ReportRow
              key={m.kind}
              label={t(`movements.${m.kind}`, {
                defaultValue: t("movements.other"),
              })}
              value={formatMoney(m.amount)}
            />
          ))}
          {report.expectedCash == null ? (
            <p className="text-caption text-neutral-500">{t("report.expectedHidden")}</p>
          ) : (
            <ReportRow label={t("report.expected")} value={formatMoney(report.expectedCash)} strong />
          )}
          {shift.closingCounted != null && (
            <>
              <ReportRow label={t("report.counted")} value={formatMoney(shift.closingCounted)} strong />
              <div className="flex justify-between text-body font-medium">
                <span>{t("history.difference")}</span>
                <Difference amount={shift.difference ?? 0} />
              </div>
              {shift.note && <p className="text-caption text-neutral-600">{shift.note}</p>}
            </>
          )}
        </ReportSection>
      </ReceiptPaper>
    );
  },
);

function ReportSection({ title, last, children }: { title: string; last?: boolean; children: React.ReactNode }) {
  return (
    <section className={cn("flex flex-col gap-1 pb-2", !last && "border-b border-dashed border-neutral-400")}>
      <h3 className="text-caption font-semibold uppercase tracking-wide text-neutral-600">{title}</h3>
      {children}
    </section>
  );
}

function ReportRow({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-4 text-body", strong && "font-semibold")}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}
