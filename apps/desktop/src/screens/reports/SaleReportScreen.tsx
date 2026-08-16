import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronDown, Download, MoreHorizontal, FileDown, HandCoins, Pencil, Trash2, TriangleAlert } from "lucide-react";
import {
  Button,
  Input,
  Select,
  Modal,
  Card,
  DataTable,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  cn,
} from "@business-suite/ui";
import { formatMoney, toRupees, PAYMENT_STATUSES, PAYMENT_MODES, SALE_CHANNELS } from "@business-suite/types";
import type { SaleReportRow } from "@business-suite/core";
import {
  getThisMonthRange,
  formatDateLabel,
  dateInputValue,
  parseDateInputStart,
  parseDateInputEnd,
  type DateRange,
} from "../../lib/date-range";
import { exportToCsv } from "../../lib/csv";
import { InvoiceScreen } from "../../components/InvoiceScreen";
import type { InvoiceViewProps } from "../../components/InvoiceView";
import type { SalePrefill } from "../SaleScreen";

type SortBy = "newest" | "oldest" | "amountDesc" | "amountAsc";

function ToolbarFilter({
  label,
  active,
  align = "start",
  children,
}: {
  label: string;
  active?: boolean;
  align?: "start" | "end";
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className={cn(active && "border-accent-400 text-accent-700")}>
          {label}
          <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-64 p-3">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ContactAvatar({ name, fallback }: { name: string | null; fallback: string }) {
  const label = name ?? fallback;
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-caption font-medium text-neutral-600">
      {label.charAt(0).toUpperCase()}
    </span>
  );
}

function RecordPaymentModal({
  open,
  sale,
  onClose,
}: {
  open: boolean;
  sale: SaleReportRow | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["reports", "common"]);
  const queryClient = useQueryClient();
  const [amount, setAmount] = React.useState<number | undefined>(undefined);
  const [accountId, setAccountId] = React.useState("");

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts(),
    enabled: open,
  });

  const mutation = useMutation({
    mutationFn: () => window.api.recordSalePayment({ saleId: sale!.id, amount: amount!, accountId, date: Date.now() }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["reports", "sale"] });
      handleClose();
    },
  });

  function handleClose() {
    setAmount(undefined);
    setAccountId("");
    onClose();
  }

  return (
    <Modal
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={t("reports:sale.recordPayment.title")}
      footer={
        <>
          <Button variant="outline" onClick={handleClose}>
            {t("common:cancel")}
          </Button>
          <Button isLoading={mutation.isPending} disabled={!amount || !accountId} onClick={() => mutation.mutate()}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select
          label={t("reports:sale.recordPayment.account")}
          required
          value={accountId}
          onValueChange={setAccountId}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <Input
          label={t("reports:sale.recordPayment.amount")}
          type="number"
          step="0.01"
          min={0}
          required
          value={amount ?? ""}
          onChange={(e) => setAmount(e.target.value ? Number(e.target.value) : undefined)}
        />
      </div>
    </Modal>
  );
}

function VoidConfirmModal({
  mode,
  onCancel,
  onConfirm,
  isLoading,
}: {
  mode: "delete" | "edit" | null;
  onCancel: () => void;
  onConfirm: () => void;
  isLoading: boolean;
}) {
  const { t } = useTranslation(["reports", "common"]);

  return (
    <Modal
      open={mode !== null}
      onOpenChange={(o) => !o && onCancel()}
      title={mode === "edit" ? t("reports:sale.confirmVoid.editTitle") : t("reports:sale.confirmVoid.deleteTitle")}
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>
            {t("common:cancel")}
          </Button>
          <Button variant="destructive" isLoading={isLoading} onClick={onConfirm}>
            {t("reports:sale.confirmVoid.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex gap-3">
        <TriangleAlert className="h-5 w-5 shrink-0 text-danger-500" aria-hidden="true" />
        <p className="text-body text-neutral-700">
          {mode === "edit" ? t("reports:sale.confirmVoid.editBody") : t("reports:sale.confirmVoid.deleteBody")}
        </p>
      </div>
    </Modal>
  );
}

export function SaleReportScreen() {
  const { t } = useTranslation(["reports", "common"]);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const [channels, setChannels] = React.useState<Set<string>>(new Set());
  const [statuses, setStatuses] = React.useState<Set<string>>(new Set());
  const [paymentModes, setPaymentModes] = React.useState<Set<string>>(new Set());
  const [sortBy, setSortBy] = React.useState<SortBy>("newest");
  const [amountMin, setAmountMin] = React.useState<number | undefined>(undefined);
  const [amountMax, setAmountMax] = React.useState<number | undefined>(undefined);
  const [amountDraft, setAmountDraft] = React.useState<{ min?: number; max?: number }>({});
  const [searchContact, setSearchContact] = React.useState("");
  const [searchDraft, setSearchDraft] = React.useState("");
  const [paymentTarget, setPaymentTarget] = React.useState<SaleReportRow | null>(null);
  const [invoiceToShow, setInvoiceToShow] = React.useState<InvoiceViewProps | null>(null);
  const [voidTarget, setVoidTarget] = React.useState<{ sale: SaleReportRow; mode: "delete" | "edit" } | null>(null);

  const voidMutation = useMutation({
    mutationFn: async () => {
      const { sale, mode } = voidTarget!;
      let prefill: SalePrefill | undefined;

      if (mode === "edit") {
        const [detail, currentItems, units] = await Promise.all([
          window.api.getSaleDetail(sale.id),
          window.api.listItems(),
          window.api.listUnits(),
        ]);
        if (detail) {
          const itemsById = new Map(currentItems.map((i) => [i.id, i]));
          const unitNameById = new Map(units.map((u) => [u.id, u.name]));
          prefill = {
            party:
              detail.partyId && detail.partyName
                ? { id: detail.partyId, name: detail.partyName, phone: detail.partyPhone, address: detail.partyAddress }
                : null,
            lines: detail.lines.map((l) => {
              const current = itemsById.get(l.itemId);
              return {
                itemId: l.itemId,
                name: l.itemName,
                qty: l.qty,
                displayQty: l.qty,
                unitPrice: toRupees(l.unitPrice),
                unitId: current?.unitId ?? null,
                unitName: current?.unitId ? (unitNameById.get(current.unitId) ?? null) : null,
                secondaryUnitId: current?.secondaryUnitId ?? null,
                secondaryUnitName: current?.secondaryUnitId ? (unitNameById.get(current.secondaryUnitId) ?? null) : null,
                unitConversionFactor: current?.unitConversionFactor ?? null,
                enteredUnit: "primary" as const,
              };
            }),
          };
        }
      }

      await window.api.voidSale(sale.id);
      return prefill;
    },
    onSuccess: (prefill) => {
      queryClient.invalidateQueries({ queryKey: ["reports", "sale"] });
      setVoidTarget(null);
      if (prefill) {
        navigate("/sales", { state: { prefill } });
      }
    },
  });

  const filters = {
    channels: channels.size > 0 ? (Array.from(channels) as (typeof SALE_CHANNELS)[number][]) : undefined,
    statuses: statuses.size > 0 ? (Array.from(statuses) as (typeof PAYMENT_STATUSES)[number][]) : undefined,
    paymentModes: paymentModes.size > 0 ? (Array.from(paymentModes) as (typeof PAYMENT_MODES)[number][]) : undefined,
    amountMin,
    amountMax,
    searchContact: searchContact || undefined,
    sortBy,
  };

  const { data } = useQuery({
    queryKey: ["reports", "sale", range.start, range.end, filters],
    queryFn: () => window.api.getSaleReport(range.start, range.end, filters),
  });

  function toggleInSet(set: Set<string>, setter: (s: Set<string>) => void, value: string) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setter(next);
  }

  async function handleDownloadInvoice(saleId: string) {
    const [detail, onboarding] = await Promise.all([window.api.getSaleDetail(saleId), window.api.getOnboardingStatus()]);
    if (!detail) return;
    setInvoiceToShow({
      businessName: onboarding?.business.name ?? "",
      invoiceNumber: detail.invoiceNumber,
      date: detail.date,
      partyName: detail.partyName,
      partyPhone: detail.partyPhone,
      partyAddress: detail.partyAddress,
      lines: detail.lines.map((l) => ({ name: l.itemName, qty: l.qty, unitPrice: toRupees(l.unitPrice) })),
      subtotal: detail.subtotal,
      discountAmount: detail.discount,
      taxAmount: detail.tax,
      total: detail.total,
    });
  }

  if (invoiceToShow) {
    return <InvoiceScreen invoice={invoiceToShow} onDone={() => setInvoiceToShow(null)} />;
  }

  const channelLabel = (channel: string) =>
    channel === "pos" ? t("reports:sale.channelPos") : t("reports:sale.channelInvoice");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-display text-neutral-900">{t("reports:sale.title")}</h1>
        <div className="flex items-center gap-2">
          <Button asChild variant="outline">
            <Link to="/pos">{t("reports:sale.quickSale")}</Link>
          </Button>
          <Button asChild>
            <Link to="/sales">{t("reports:sale.saleInvoice")}</Link>
          </Button>
        </div>
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <ToolbarFilter label={t("reports:sale.filters.view")} active={channels.size > 0}>
              <div className="flex flex-col gap-2">
                {SALE_CHANNELS.map((c) => (
                  <label key={c} className="flex items-center gap-2 text-body text-neutral-700">
                    <input
                      type="checkbox"
                      checked={channels.has(c)}
                      onChange={() => toggleInSet(channels, setChannels, c)}
                    />
                    {channelLabel(c)}
                  </label>
                ))}
              </div>
            </ToolbarFilter>

            <ToolbarFilter label={t("reports:sale.filters.status")} active={statuses.size > 0}>
              <div className="flex flex-col gap-2">
                {PAYMENT_STATUSES.map((s) => (
                  <label key={s} className="flex items-center gap-2 text-body text-neutral-700">
                    <input
                      type="checkbox"
                      checked={statuses.has(s)}
                      onChange={() => toggleInSet(statuses, setStatuses, s)}
                    />
                    {t(`reports:sale.filters.status${s.charAt(0).toUpperCase()}${s.slice(1)}`)}
                  </label>
                ))}
              </div>
            </ToolbarFilter>

            <ToolbarFilter label={t("reports:sale.filters.method")} active={paymentModes.size > 0}>
              <div className="flex flex-col gap-2">
                {PAYMENT_MODES.map((m) => (
                  <label key={m} className="flex items-center gap-2 text-body text-neutral-700">
                    <input
                      type="checkbox"
                      checked={paymentModes.has(m)}
                      onChange={() => toggleInSet(paymentModes, setPaymentModes, m)}
                    />
                    {t(`reports:sale.filters.method${m.charAt(0).toUpperCase()}${m.slice(1)}`)}
                  </label>
                ))}
              </div>
            </ToolbarFilter>

            <ToolbarFilter label={t("reports:sale.filters.date")}>
              <div className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-caption text-neutral-600">
                  {t("reports:shell.from")}
                  <input
                    type="date"
                    value={dateInputValue(range.start)}
                    onChange={(e) => setRange((r) => ({ ...r, start: parseDateInputStart(e.target.value) }))}
                    className="h-9 rounded border border-neutral-300 px-2 text-body"
                  />
                </label>
                <label className="flex flex-col gap-1 text-caption text-neutral-600">
                  {t("reports:shell.to")}
                  <input
                    type="date"
                    value={dateInputValue(range.end - 1)}
                    onChange={(e) => setRange((r) => ({ ...r, end: parseDateInputEnd(e.target.value) }))}
                    className="h-9 rounded border border-neutral-300 px-2 text-body"
                  />
                </label>
              </div>
            </ToolbarFilter>

            <ToolbarFilter label={t("reports:sale.filters.sort")} active={sortBy !== "newest"}>
              <div className="flex flex-col gap-2">
                {(
                  [
                    ["newest", t("reports:sale.filters.sortNewest")],
                    ["oldest", t("reports:sale.filters.sortOldest")],
                    ["amountDesc", t("reports:sale.filters.sortAmountDesc")],
                    ["amountAsc", t("reports:sale.filters.sortAmountAsc")],
                  ] as [SortBy, string][]
                ).map(([value, label]) => (
                  <label key={value} className="flex items-center gap-2 text-body text-neutral-700">
                    <input type="radio" name="sortBy" checked={sortBy === value} onChange={() => setSortBy(value)} />
                    {label}
                  </label>
                ))}
              </div>
            </ToolbarFilter>

            <ToolbarFilter label={t("reports:sale.filters.amount")} active={amountMin != null || amountMax != null}>
              <div className="flex flex-col gap-2">
                <Input
                  type="number"
                  placeholder={t("reports:sale.filters.minAmount")}
                  value={amountDraft.min ?? ""}
                  onChange={(e) => setAmountDraft((d) => ({ ...d, min: e.target.value ? Number(e.target.value) : undefined }))}
                />
                <Input
                  type="number"
                  placeholder={t("reports:sale.filters.maxAmount")}
                  value={amountDraft.max ?? ""}
                  onChange={(e) => setAmountDraft((d) => ({ ...d, max: e.target.value ? Number(e.target.value) : undefined }))}
                />
                <Button
                  size="sm"
                  onClick={() => {
                    setAmountMin(amountDraft.min);
                    setAmountMax(amountDraft.max);
                  }}
                >
                  {t("reports:sale.filters.apply")}
                </Button>
              </div>
            </ToolbarFilter>

            <ToolbarFilter label={t("reports:sale.filters.search")} active={!!searchContact}>
              <div className="flex flex-col gap-2">
                <Input
                  placeholder={t("reports:sale.filters.searchPlaceholder")}
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                />
                <Button size="sm" onClick={() => setSearchContact(searchDraft)}>
                  {t("reports:sale.filters.search")}
                </Button>
              </div>
            </ToolbarFilter>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              data &&
              exportToCsv(
                "sale-report.csv",
                [
                  { header: t("common:date"), get: (r: SaleReportRow) => formatDateLabel(r.date) },
                  { header: t("reports:sale.invoiceNumber"), get: (r: SaleReportRow) => r.invoiceNumber },
                  { header: t("reports:sale.channel"), get: (r: SaleReportRow) => channelLabel(r.channel) },
                  { header: t("reports:sale.party"), get: (r: SaleReportRow) => r.partyName ?? t("common:walkInCustomer") },
                  { header: t("reports:sale.status"), get: (r: SaleReportRow) => r.paymentStatus },
                  { header: t("common:total"), get: (r: SaleReportRow) => formatMoney(r.total) },
                  { header: t("reports:sale.balance"), get: (r: SaleReportRow) => formatMoney(r.balance) },
                ],
                data.rows,
              )
            }
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {t("common:export")}
          </Button>
        </div>

        <div className="flex flex-wrap gap-x-10 gap-y-3 px-4 py-4">
          <div>
            <p className="text-caption text-neutral-500">{t("reports:sale.totalSales")}</p>
            <p className="mt-1 text-headline font-semibold text-neutral-900">{formatMoney(data?.totalAmount ?? 0)}</p>
          </div>
          <div>
            <p className="text-caption text-neutral-500">{t("reports:sale.totalPaid")}</p>
            <p className="mt-1 text-headline font-semibold text-success-600">{formatMoney(data?.totalPaid ?? 0)}</p>
          </div>
          <div>
            <p className="text-caption text-neutral-500">{t("reports:sale.totalUnpaid")}</p>
            <p className="mt-1 text-headline font-semibold text-danger-600">{formatMoney(data?.totalUnpaid ?? 0)}</p>
          </div>
        </div>

        <DataTable<SaleReportRow>
          className="rounded-t-none shadow-none ring-0"
          rows={data?.rows ?? []}
          getRowId={(r) => r.id}
          columns={[
            { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
            { key: "channel", header: t("reports:sale.channel"), render: (r) => channelLabel(r.channel) },
            {
              key: "party",
              header: t("reports:sale.party"),
              render: (r) => (
                <span className="flex items-center gap-2">
                  <ContactAvatar name={r.partyName} fallback={t("common:walkInCustomer")} />
                  {r.partyName ?? t("common:walkInCustomer")}
                </span>
              ),
            },
            {
              key: "status",
              header: t("reports:sale.status"),
              render: (r) =>
                r.voidedAt ? (
                  <span className="text-neutral-400 line-through">{t("reports:sale.voided")}</span>
                ) : (
                  `${r.paymentStatus}${r.paymentMode ? ` / ${r.paymentMode}` : ""}`
                ),
            },
            { key: "total", header: t("common:total"), align: "end", render: (r) => formatMoney(r.total) },
            {
              key: "balance",
              header: t("reports:sale.balance"),
              align: "end",
              render: (r) => (
                <span className={r.balance > 0 ? "font-medium text-danger-600" : "font-medium text-success-600"}>
                  {formatMoney(r.balance)}
                </span>
              ),
            },
            {
              key: "actions",
              header: "",
              align: "end",
              render: (r) => (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="rounded-full p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent>
                    <DropdownMenuItem onSelect={() => handleDownloadInvoice(r.id)}>
                      <FileDown className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                      {t("reports:sale.actions.downloadInvoice")}
                    </DropdownMenuItem>
                    {!r.voidedAt && r.balance > 0 && (
                      <DropdownMenuItem onSelect={() => setPaymentTarget(r)}>
                        <HandCoins className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                        {t("reports:sale.actions.recordPayment")}
                      </DropdownMenuItem>
                    )}
                    {!r.voidedAt && (
                      <>
                        <DropdownMenuItem onSelect={() => setVoidTarget({ sale: r, mode: "edit" })}>
                          <Pencil className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                          {t("common:edit")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onSelect={() => setVoidTarget({ sale: r, mode: "delete" })}
                          className="text-danger-600"
                        >
                          <Trash2 className="h-4 w-4 text-danger-400" aria-hidden="true" />
                          {t("common:delete")}
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              ),
            },
          ]}
        />
      </Card>

      <RecordPaymentModal open={paymentTarget !== null} sale={paymentTarget} onClose={() => setPaymentTarget(null)} />
      <VoidConfirmModal
        mode={voidTarget?.mode ?? null}
        onCancel={() => setVoidTarget(null)}
        onConfirm={() => voidMutation.mutate()}
        isLoading={voidMutation.isPending}
      />
    </div>
  );
}
