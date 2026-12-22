import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { ClipboardList, HandCoins, MessageCircle } from "lucide-react";
import { Button, DataTable, EmptyState, cn, Stat, StatCard } from "@business-suite/ui";
import { formatMoney, now } from "@business-suite/types";
import type { AgeingRow } from "@business-suite/core";
import { ReportShell } from "../../components/ReportShell";
import { PaymentReminder, type ReminderFor } from "../../components/PaymentReminder";
import { ReminderQueue } from "../../components/ReminderQueue";
import { ToggleGroup } from "../../components/ToggleGroup";
import { AreaFilter, useAreaFilter } from "../../components/AreaFilter";
import { DocumentShell } from "../../components/DocumentShell";
import { DocumentHeader, PaymentDetailsBlock } from "../../components/DocumentHeader";
import { csvMoney } from "../../lib/csv";
import { formatDateLabel } from "../../lib/date-range";
import { downloadTable } from "../../lib/spreadsheet";

const BUCKET_KEYS = ["days0", "days31", "days61", "days90"] as const;

const toReminder = (r: AgeingRow): ReminderFor => ({
  partyId: r.partyId,
  name: r.name,
  phone: r.phone,
  balance: r.balance,
  overdue: r.overdue,
  oldestOpenAt: r.oldestOpenAt,
  remindersOff: r.remindersOff,
});

/**
 * Who owes the shop and for how long (plans/research/credit-control.md): payments clear
 * the oldest amounts first; overdue = older than the customer's credit days. "Reminders to
 * send" and the per-area collection list come from plans/research/khata.md.
 */
export function AgeingScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["reports", "ageing"],
    queryFn: () => window.api.getReceivablesAgeing(),
  });
  const { data } = query;
  const [view, setView] = React.useState<"all" | "remind">("all");
  const [collectionList, setCollectionList] = React.useState(false);
  const money = (paisa: number) => (paisa ? formatMoney(paisa) : "—");

  const areaFilter = useAreaFilter(data?.rows ?? []);
  const inArea = (data?.rows ?? []).filter(areaFilter.matches);
  const rows = view === "remind" ? inArea.filter((r) => r.dueForReminder) : inArea;
  const toRemind = inArea.filter((r) => r.dueForReminder).length;
  // Tick customers → "Send reminders": one after another (WhatsApp opens one chat at a time).
  const [selected, setSelected] = React.useState<ReadonlySet<string>>(new Set());
  const ticked = rows.filter((r) => selected.has(r.partyId));
  const [sending, setSending] = React.useState<ReminderFor[] | null>(null);
  if (collectionList) {
    return (
      <CollectionList
        rows={inArea}
        areaLabel={areaFilter.label}
        showArea={!areaFilter.isFiltered}
        onDone={() => setCollectionList(false)}
      />
    );
  }

  return (
    <ReportShell
      title={t("reports:ageing.title")}
      query={query}
      skeleton={{ cards: 2, columns: 7 }}
      filters={<AreaFilter filter={areaFilter} />}
      actions={
        <Button variant="outline" size="sm" disabled={inArea.length === 0} onClick={() => setCollectionList(true)}>
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          {t("reports:ageing.collectionList")}
        </Button>
      }
      toolbar={
        <ToggleGroup
          label={t("reports:ageing.viewLabel")}
          value={view}
          onChange={setView}
          options={[
            { value: "all", label: t("reports:ageing.viewAll") },
            {
              value: "remind",
              label: t("reports:ageing.viewRemind", { count: toRemind }),
            },
          ]}
        />
      }
      summary={
        <StatCard className="sm:grid-cols-2">
          <Stat label={t("reports:ageing.totalReceivable")} value={formatMoney(inArea.reduce((s, r) => s + r.balance, 0))} />
          <Stat
            label={t("reports:ageing.totalOverdue")}
            value={formatMoney(inArea.reduce((s, r) => s + r.overdue, 0))}
            tone={inArea.some((r) => r.overdue > 0) ? "negative" : "neutral"}
          />
        </StatCard>
      }
      onExport={(format) =>
        data &&
        downloadTable(
          "receivables-ageing",
          [
            {
              header: t("reports:ageing.customer"),
              get: (r: AgeingRow) => r.name,
            },
            {
              header: t("reports:ageing.phone"),
              get: (r: AgeingRow) => r.phone ?? "",
            },
            {
              header: t("reports:ageing.area"),
              get: (r: AgeingRow) => r.area ?? "",
            },
            ...BUCKET_KEYS.map((key, i) => ({
              header: t(`reports:ageing.${key}`),
              get: (r: AgeingRow) => csvMoney(r.buckets[i]!),
            })),
            {
              header: t("reports:ageing.total"),
              get: (r: AgeingRow) => csvMoney(r.balance),
            },
            {
              header: t("reports:ageing.overdue"),
              get: (r: AgeingRow) => csvMoney(r.overdue),
            },
            {
              header: t("reports:ageing.creditDays"),
              get: (r: AgeingRow) => r.creditDays,
            },
          ],
          rows,
          format,
        )
      }
    >
      <DataTable<AgeingRow>
        rows={rows}
        getRowId={(r) => r.partyId}
        onRowClick={(r) => navigate(`/parties?party=${r.partyId}`)}
        selection={{
          selected,
          onChange: setSelected,
          bar: (
            <>
              <span className="font-medium">{t("reports:ageing.selected", { count: ticked.length })}</span>
              <Button size="sm" variant="success" className="ms-auto" onClick={() => setSending(ticked.map(toReminder))}>
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {t("reports:ageing.sendReminders", { count: ticked.length })}
              </Button>
            </>
          ),
          selectPageLabel: t("reports:ageing.selectAll"),
          selectRowLabel: t("reports:ageing.selectRow"),
          clearLabel: t("reports:ageing.clearSelection"),
        }}
        emptyState={
          view === "remind" ? (
            <EmptyState
              icon={HandCoins}
              title={t("reports:ageing.noRemindersTitle")}
              description={t("reports:ageing.noRemindersDescription")}
            />
          ) : (
            <EmptyState
              icon={HandCoins}
              title={t("reports:ageing.emptyTitle")}
              description={t("reports:ageing.emptyDescription")}
            />
          )
        }
        columns={[
          {
            key: "customer",
            header: t("reports:ageing.customer"),
            render: (r) => (
              <span className="flex flex-col">
                {r.name}
                <span className="text-caption text-neutral-500">
                  {[t("reports:ageing.terms", { count: r.creditDays }), r.area].filter(Boolean).join(" · ")}
                </span>
                {r.lastRemindedAt && (
                  <span className="text-caption text-neutral-500">
                    {t("reports:ageing.reminded", {
                      date: formatDateLabel(r.lastRemindedAt),
                    })}
                  </span>
                )}
              </span>
            ),
          },
          ...BUCKET_KEYS.map((key, i) => ({
            key,
            header: t(`reports:ageing.${key}`),
            align: "end" as const,
            render: (r: AgeingRow) => (
              <span className={cn(i === 3 && r.buckets[3] > 0 && "text-danger-600")}>{money(r.buckets[i]!)}</span>
            ),
          })),
          {
            key: "total",
            header: t("reports:ageing.total"),
            align: "end",
            render: (r) => <span className="font-medium">{formatMoney(r.balance)}</span>,
          },
          {
            key: "overdue",
            header: t("reports:ageing.overdue"),
            align: "end",
            render: (r) => <span className={cn(r.overdue > 0 && "font-medium text-danger-600")}>{money(r.overdue)}</span>,
          },
          {
            key: "remind",
            header: "",
            align: "end",
            render: (r) => (
              // The row opens the khata; the reminder buttons must not.
              <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                <PaymentReminder compact reminder={toReminder(r)} />
              </div>
            ),
          },
        ]}
      />
      <ReminderQueue
        reminders={sending}
        onClose={() => {
          setSending(null);
          setSelected(new Set());
        }}
      />
    </ReportShell>
  );
}

/** A printed sheet for a collection round: who to visit, what they owe, and a blank column to write what was collected. */
function CollectionList({
  rows,
  areaLabel,
  showArea,
  onDone,
}: {
  rows: AgeingRow[];
  areaLabel: string;
  showArea: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation(["reports", "common"]);
  const total = rows.reduce((s, r) => s + r.balance, 0);
  const today = formatDateLabel(now());
  return (
    <DocumentShell
      fileName={`Collection-list-${areaLabel.replace(/[^\p{L}\p{N}]+/gu, "-")}-${today.replace(/\s+/g, "-")}.pdf`}
      onDone={onDone}
    >
      <div className="flex flex-col gap-6 p-10 text-body text-neutral-900">
        <style>{"@page { size: A4; margin: 14mm; }"}</style>
        <DocumentHeader>
          <p className="text-body font-semibold text-neutral-900">{t("reports:ageing.collectionList")}</p>
          <p className="text-caption text-neutral-500">{areaLabel}</p>
          <p className="text-caption text-neutral-500">{today}</p>
        </DocumentHeader>
        <table className="w-full text-body">
          <thead className="[display:table-header-group]">
            <tr className="border-b border-neutral-300 text-caption text-neutral-500">
              <th className="py-2 text-start">{t("reports:ageing.customer")}</th>
              <th className="py-2 text-end">{t("reports:ageing.total")}</th>
              <th className="py-2 text-end">{t("reports:ageing.overdue")}</th>
              <th className="w-32 py-2 text-end">{t("reports:ageing.collected")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.partyId} className="border-b border-neutral-200 [break-inside:avoid]">
                <td className="py-3">
                  <span className="font-medium">{r.name}</span>
                  <span dir="auto" className="block text-caption text-neutral-600">
                    {[r.phone, r.address, showArea ? r.area : null].filter(Boolean).join(" · ")}
                  </span>
                </td>
                <td className="py-3 text-end tabular-nums">{formatMoney(r.balance)}</td>
                <td className="py-3 text-end tabular-nums">{r.overdue ? formatMoney(r.overdue) : "—"}</td>
                <td className="py-3">
                  <span className="block h-6 border-b border-dashed border-neutral-400" aria-hidden="true" />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td className="py-3">{t("reports:ageing.customersCount", { count: rows.length })}</td>
              <td className="py-3 text-end tabular-nums">{formatMoney(total)}</td>
              <td />
              <td />
            </tr>
          </tfoot>
        </table>
        <PaymentDetailsBlock />
      </div>
    </DocumentShell>
  );
}
