import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { Users, Plus, Search, ArrowDownCircle, ArrowUpCircle, FileText, Trash2 } from "lucide-react";
import { Button, Input, Select, Modal, Drawer, EmptyState, DataTable, cn } from "@business-suite/ui";
import { formatMoney, toRupees } from "@business-suite/types";
import { createPartySchema, type CreatePartyInput } from "@business-suite/core/client";
import type { PartyWithBalance, PartyStatementRow, SaleDetail, PurchaseDetail } from "@business-suite/core";
import { formatDateLabel } from "../lib/date-range";

// A practical "no upper bound" sentinel — the Khata ledger always shows full history,
// not a date-range slice the way the Reports tab's Party Statement does.
const LEDGER_START = 0;
const LEDGER_END = Date.UTC(2100, 0, 1);

const LEDGER_TYPE_KEYS: Record<string, string> = {
  sale: "sale",
  purchase: "purchase",
  payment: "payment",
  opening_balance: "openingBalance",
  reversal: "reversal",
};

interface LedgerRowsProps {
  rows: PartyStatementRow[];
  onSelectPayment: (row: PartyStatementRow) => void;
  onSelectSale: (saleId: string) => void;
  onSelectPurchase: (purchaseId: string) => void;
}

function PartyLedgerTable({ rows, onSelectPayment, onSelectSale, onSelectPurchase }: LedgerRowsProps) {
  const { t } = useTranslation(["parties", "common"]);

  // A payment that's already been reversed shouldn't open the edit drawer again —
  // it's superseded, shown as historical/read-only instead.
  const reversedIds = new Set(rows.filter((r) => r.refType === "reversal" && r.refId).map((r) => r.refId!));

  if (rows.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title={t("parties:ledger.emptyTitle")}
        description={t("parties:ledger.emptyDescription")}
      />
    );
  }

  return (
    <DataTable<PartyStatementRow>
      rows={rows}
      getRowId={(r) => r.id}
      isRowClickable={(r) => (r.refType === "payment" && !reversedIds.has(r.id)) || r.refType === "sale" || r.refType === "purchase"}
      onRowClick={(r) => {
        if (r.refType === "payment" && !reversedIds.has(r.id)) onSelectPayment(r);
        else if (r.refType === "sale" && r.refId) onSelectSale(r.refId);
        else if (r.refType === "purchase" && r.refId) onSelectPurchase(r.refId);
      }}
      columns={[
        { key: "date", header: t("common:date"), render: (r) => formatDateLabel(r.date) },
        {
          key: "type",
          header: t("parties:ledger.type"),
          render: (r) => (
            <span className="inline-flex items-center gap-1.5">
              {t(`parties:ledger.types.${(r.refType && LEDGER_TYPE_KEYS[r.refType]) || "adjustment"}`)}
              {r.refType === "payment" && reversedIds.has(r.id) && (
                <span className="text-caption text-neutral-400">{t("parties:ledger.reversedBadge")}</span>
              )}
            </span>
          ),
        },
        {
          key: "youGave",
          header: t("parties:youGave"),
          align: "end",
          render: (r) =>
            r.amountDelta > 0 ? (
              <span className="font-medium text-danger-600">{formatMoney(r.amountDelta)}</span>
            ) : (
              <span className="text-neutral-300">—</span>
            ),
        },
        {
          key: "youGot",
          header: t("parties:youGot"),
          align: "end",
          render: (r) =>
            r.amountDelta < 0 ? (
              <span className="font-medium text-success-600">{formatMoney(Math.abs(r.amountDelta))}</span>
            ) : (
              <span className="text-neutral-300">—</span>
            ),
        },
        {
          key: "balance",
          header: t("parties:ledger.balance"),
          align: "end",
          render: (r) => formatMoney(Math.abs(r.runningBalance)),
        },
      ]}
    />
  );
}

interface PaymentFormValues {
  amount: number;
  accountId: string;
  notes?: string;
}

function PaymentModal({
  direction,
  party,
  onClose,
}: {
  direction: "in" | "out" | null;
  party: PartyWithBalance | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const queryClient = useQueryClient();

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts(),
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<PaymentFormValues>({ defaultValues: { accountId: "" } });

  React.useEffect(() => {
    if (direction && accounts.length > 0 && !watch("accountId")) {
      setValue("accountId", accounts[0]!.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direction, accounts]);

  const mutation = useMutation({
    mutationFn: (values: PaymentFormValues) =>
      window.api.recordPartyPayment({
        partyId: party!.id,
        accountId: values.accountId,
        direction: direction!,
        amount: values.amount,
        notes: values.notes,
        date: Date.now(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      queryClient.invalidateQueries({ queryKey: ["accounts"] });
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      reset();
      onClose();
    },
  });

  return (
    <Modal
      open={direction !== null && party !== null}
      onOpenChange={(open) => !open && onClose()}
      title={direction === "in" ? t("parties:youGot") : t("parties:youGave")}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={handleSubmit((v) => mutation.mutate(v))} isLoading={mutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => mutation.mutate(v))}>
        <Input
          label={t("parties:paymentModal.amount")}
          type="number"
          min={0.01}
          step="0.01"
          required
          {...register("amount", { valueAsNumber: true, required: true, min: 0.01 })}
          error={errors.amount?.message}
        />
        <Select
          label={t("parties:paymentModal.account")}
          required
          value={watch("accountId")}
          onValueChange={(value) => setValue("accountId", value)}
          options={accounts.map((a) => ({ value: a.id, label: a.name }))}
        />
        <Input label={t("common:notes")} {...register("notes")} />
      </form>
    </Modal>
  );
}

function EditPaymentDrawer({
  entry,
  partyId,
  onClose,
}: {
  entry: PartyStatementRow | null;
  partyId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation(["parties", "common"]);
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = React.useState(false);

  const { data: accounts = [] } = useQuery({
    queryKey: ["accounts"],
    queryFn: () => window.api.listAccounts(),
  });

  const direction: "in" | "out" = (entry?.amountDelta ?? 0) < 0 ? "in" : "out";

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<PaymentFormValues>({ defaultValues: { accountId: "" } });

  React.useEffect(() => {
    if (entry) {
      reset({ amount: toRupees(Math.abs(entry.amountDelta)), accountId: accounts[0]?.id ?? "", notes: "" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry?.id, accounts.length]);

  function invalidateAll() {
    queryClient.invalidateQueries({ queryKey: ["parties"] });
    queryClient.invalidateQueries({ queryKey: ["accounts"] });
    queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
  }

  const editMutation = useMutation({
    mutationFn: (values: PaymentFormValues) =>
      window.api.editPartyPayment({
        entryId: entry!.id,
        partyId: partyId!,
        accountId: values.accountId,
        direction,
        amount: values.amount,
        notes: values.notes,
        date: Date.now(),
      }),
    onSuccess: () => {
      invalidateAll();
      onClose();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: () => window.api.deletePartyPayment(entry!.id),
    onSuccess: () => {
      invalidateAll();
      setConfirmingDelete(false);
      onClose();
    },
  });

  return (
    <Drawer
      open={entry !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("parties:editPayment.title")}
      footer={
        <>
          <Button
            variant="outline"
            className="me-auto border-danger-300 text-danger-700 hover:bg-danger-50"
            onClick={() => setConfirmingDelete(true)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {t("parties:editPayment.delete")}
          </Button>
          <Button variant="outline" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button onClick={handleSubmit((v) => editMutation.mutate(v))} isLoading={editMutation.isPending}>
            {t("common:save")}
          </Button>
        </>
      }
    >
      {confirmingDelete ? (
        <div className="flex flex-col gap-4">
          <p className="text-body text-neutral-900">{t("parties:editPayment.deleteConfirmTitle")}</p>
          <p className="text-caption text-neutral-500">{t("parties:editPayment.deleteConfirmDescription")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmingDelete(false)}>
              {t("common:cancel")}
            </Button>
            <Button
              className="bg-danger-600 hover:bg-danger-700"
              isLoading={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {t("parties:editPayment.delete")}
            </Button>
          </div>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((v) => editMutation.mutate(v))}>
          <Input
            label={t("parties:paymentModal.amount")}
            type="number"
            min={0.01}
            step="0.01"
            required
            {...register("amount", { valueAsNumber: true, required: true, min: 0.01 })}
            error={errors.amount?.message}
          />
          <Select
            label={t("parties:paymentModal.account")}
            required
            value={watch("accountId")}
            onValueChange={(value) => setValue("accountId", value)}
            options={accounts.map((a) => ({ value: a.id, label: a.name }))}
          />
          <Input label={t("common:notes")} {...register("notes")} />
        </form>
      )}
    </Drawer>
  );
}

function SaleDetailDrawer({ saleId, onClose }: { saleId: string | null; onClose: () => void }) {
  const { t } = useTranslation(["parties", "invoice", "common"]);
  const { data } = useQuery<SaleDetail | null>({
    queryKey: ["sales", "detail", saleId],
    queryFn: () => window.api.getSaleDetail(saleId!),
    enabled: !!saleId,
  });

  return (
    <Drawer open={saleId !== null} onOpenChange={(open) => !open && onClose()} title={t("parties:saleDetail.title")}>
      {data && (
        <div className="flex flex-col gap-4">
          <div className="flex justify-between text-body">
            <span className="text-neutral-500">{t("parties:saleDetail.invoiceNumber")}</span>
            <span className="font-medium text-neutral-900">{data.invoiceNumber}</span>
          </div>
          <div className="flex justify-between text-body">
            <span className="text-neutral-500">{t("common:date")}</span>
            <span className="text-neutral-900">{formatDateLabel(data.date)}</span>
          </div>
          {data.partyName && (
            <div className="flex justify-between text-body">
              <span className="text-neutral-500">{t("invoice:billTo")}</span>
              <span className="text-neutral-900">{data.partyName}</span>
            </div>
          )}
          <table className="w-full text-body">
            <thead>
              <tr className="border-b border-neutral-200 text-caption text-neutral-500">
                <th className="py-2 text-start">{t("invoice:item")}</th>
                <th className="py-2 text-end">{t("invoice:qty")}</th>
                <th className="py-2 text-end">{t("invoice:amount")}</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((line, i) => (
                <tr key={i} className="border-b border-neutral-100">
                  <td className="py-2">{line.itemName}</td>
                  <td className="py-2 text-end">{line.qty}</td>
                  <td className="py-2 text-end">{formatMoney(line.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-col items-end gap-1 border-t border-neutral-200 pt-3">
            <div className="flex w-48 justify-between text-body text-neutral-500">
              <span>{t("common:subtotal")}</span>
              <span>{formatMoney(data.subtotal)}</span>
            </div>
            {data.discount > 0 && (
              <div className="flex w-48 justify-between text-body text-neutral-500">
                <span>{t("common:discount")}</span>
                <span>-{formatMoney(data.discount)}</span>
              </div>
            )}
            {data.tax > 0 && (
              <div className="flex w-48 justify-between text-body text-neutral-500">
                <span>{t("common:tax")}</span>
                <span>{formatMoney(data.tax)}</span>
              </div>
            )}
            <div className="flex w-48 justify-between text-headline text-neutral-900">
              <span>{t("common:total")}</span>
              <span>{formatMoney(data.total)}</span>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}

function PurchaseDetailDrawer({ purchaseId, onClose }: { purchaseId: string | null; onClose: () => void }) {
  const { t } = useTranslation(["parties", "invoice", "common"]);
  const { data } = useQuery<PurchaseDetail | null>({
    queryKey: ["purchases", "detail", purchaseId],
    queryFn: () => window.api.getPurchaseDetail(purchaseId!),
    enabled: !!purchaseId,
  });

  return (
    <Drawer
      open={purchaseId !== null}
      onOpenChange={(open) => !open && onClose()}
      title={t("parties:purchaseDetail.title")}
    >
      {data && (
        <div className="flex flex-col gap-4">
          {data.billNumber && (
            <div className="flex justify-between text-body">
              <span className="text-neutral-500">{t("parties:purchaseDetail.billNumber")}</span>
              <span className="font-medium text-neutral-900">{data.billNumber}</span>
            </div>
          )}
          <div className="flex justify-between text-body">
            <span className="text-neutral-500">{t("common:date")}</span>
            <span className="text-neutral-900">{formatDateLabel(data.date)}</span>
          </div>
          {data.partyName && (
            <div className="flex justify-between text-body">
              <span className="text-neutral-500">{t("parties:purchaseDetail.supplier")}</span>
              <span className="text-neutral-900">{data.partyName}</span>
            </div>
          )}
          <table className="w-full text-body">
            <thead>
              <tr className="border-b border-neutral-200 text-caption text-neutral-500">
                <th className="py-2 text-start">{t("invoice:item")}</th>
                <th className="py-2 text-end">{t("invoice:qty")}</th>
                <th className="py-2 text-end">{t("invoice:amount")}</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((line, i) => (
                <tr key={i} className="border-b border-neutral-100">
                  <td className="py-2">{line.itemName}</td>
                  <td className="py-2 text-end">{line.qty}</td>
                  <td className="py-2 text-end">{formatMoney(line.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-end border-t border-neutral-200 pt-3 text-headline text-neutral-900">
            <div className="flex w-48 justify-between">
              <span>{t("common:total")}</span>
              <span>{formatMoney(data.total)}</span>
            </div>
          </div>
        </div>
      )}
    </Drawer>
  );
}

export function PartiesScreen() {
  const { t } = useTranslation(["parties", "common"]);
  const [search, setSearch] = React.useState("");
  const [modalOpen, setModalOpen] = React.useState(false);
  const [selectedPartyId, setSelectedPartyId] = React.useState<string | null>(null);
  const [paymentDirection, setPaymentDirection] = React.useState<"in" | "out" | null>(null);
  const [editingEntry, setEditingEntry] = React.useState<PartyStatementRow | null>(null);
  const [viewingSaleId, setViewingSaleId] = React.useState<string | null>(null);
  const [viewingPurchaseId, setViewingPurchaseId] = React.useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: parties = [], isLoading } = useQuery({
    queryKey: ["parties", search],
    queryFn: () => window.api.listParties(search || undefined),
  });

  const selectedParty = parties.find((p) => p.id === selectedPartyId) ?? null;

  const { data: ledger } = useQuery({
    queryKey: ["parties", "ledger", selectedPartyId],
    queryFn: () => window.api.getPartyStatement(selectedPartyId!, LEDGER_START, LEDGER_END),
    enabled: !!selectedPartyId,
  });

  const totals = parties.reduce(
    (acc, p) => {
      if (p.balance > 0) acc.get += p.balance;
      else if (p.balance < 0) acc.give += -p.balance;
      return acc;
    },
    { get: 0, give: 0 },
  );

  const createMutation = useMutation({
    mutationFn: (input: CreatePartyInput) => window.api.createParty(input),
    onSuccess: (party) => {
      queryClient.invalidateQueries({ queryKey: ["parties"] });
      setModalOpen(false);
      setSelectedPartyId(party.id);
    },
  });

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<CreatePartyInput>({
    resolver: zodResolver(createPartySchema),
    defaultValues: { type: "customer", openingBalance: 0 },
  });

  function onOpenChange(open: boolean) {
    setModalOpen(open);
    if (!open) reset({ type: "customer", openingBalance: 0 });
  }

  return (
    <div className="flex h-full gap-6">
      <div className="flex w-80 shrink-0 flex-col gap-4">
        <div className="flex items-center justify-between">
          <h1 className="text-display text-neutral-900">{t("parties:title")}</h1>
          <Button size="sm" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("parties:addParty")}
          </Button>
        </div>

        {parties.length > 0 && (
          <div className="grid grid-cols-2 divide-x divide-neutral-200 rounded-lg border border-neutral-200 bg-white shadow-sm rtl:divide-x-reverse">
            <div className="px-3 py-2.5">
              <p className="text-caption text-neutral-500">{t("parties:youWillGive")}</p>
              <p className="text-body font-semibold text-danger-600">{formatMoney(totals.give)}</p>
            </div>
            <div className="px-3 py-2.5">
              <p className="text-caption text-neutral-500">{t("parties:youWillGet")}</p>
              <p className="text-body font-semibold text-success-600">{formatMoney(totals.get)}</p>
            </div>
          </div>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" aria-hidden="true" />
          <Input
            placeholder={t("parties:searchPlaceholder")}
            className="ps-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {!isLoading && parties.length === 0 ? (
          <EmptyState
            icon={Users}
            title={t("parties:emptyTitle")}
            description={t("parties:emptyDescription")}
            action={<Button onClick={() => setModalOpen(true)}>{t("parties:addParty")}</Button>}
          />
        ) : (
          <div className="flex-1 overflow-y-auto rounded-lg border border-neutral-200 bg-white shadow-sm">
            {parties.map((party) => (
              <button
                key={party.id}
                type="button"
                onClick={() => setSelectedPartyId(party.id)}
                className={cn(
                  "flex w-full items-center justify-between border-b border-neutral-100 px-4 py-3 text-start transition-colors last:border-0 hover:bg-neutral-50",
                  selectedPartyId === party.id && "bg-accent-50 hover:bg-accent-50",
                )}
              >
                <div className="min-w-0">
                  <div className="truncate text-body font-medium text-neutral-900">{party.name}</div>
                  <div className="text-caption text-neutral-500">{party.phone ?? "—"}</div>
                </div>
                <span
                  className={cn(
                    "shrink-0 text-body font-medium",
                    party.balance === 0
                      ? "text-neutral-400"
                      : party.balance > 0
                        ? "text-success-600"
                        : "text-danger-600",
                  )}
                >
                  {formatMoney(Math.abs(party.balance))}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {!selectedParty ? (
          <EmptyState
            icon={Users}
            title={t("parties:selectPartyTitle")}
            description={t("parties:selectPartyDescription")}
          />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-neutral-200 pb-4">
              <div>
                <h2 className="text-headline text-neutral-900">{selectedParty.name}</h2>
                <p className="text-caption text-neutral-500">{selectedParty.phone ?? "—"}</p>
              </div>
              <div className="text-end">
                <p className="text-caption text-neutral-500">
                  {selectedParty.balance === 0
                    ? t("parties:settled")
                    : selectedParty.balance > 0
                      ? t("parties:youWillGet")
                      : t("parties:youWillGive")}
                </p>
                <p
                  className={cn(
                    "text-display",
                    selectedParty.balance === 0
                      ? "text-neutral-900"
                      : selectedParty.balance > 0
                        ? "text-success-600"
                        : "text-danger-600",
                  )}
                >
                  {formatMoney(Math.abs(selectedParty.balance))}
                </p>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1 border-danger-300 text-danger-700 hover:bg-danger-50"
                onClick={() => setPaymentDirection("out")}
              >
                <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
                {t("parties:youGave")}
              </Button>
              <Button
                variant="outline"
                className="flex-1 border-success-300 text-success-700 hover:bg-success-50"
                onClick={() => setPaymentDirection("in")}
              >
                <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
                {t("parties:youGot")}
              </Button>
            </div>

            <div>
              <h3 className="mb-2 text-headline text-neutral-900">{t("parties:ledger.title")}</h3>
              <PartyLedgerTable
                rows={ledger?.rows ?? []}
                onSelectPayment={setEditingEntry}
                onSelectSale={setViewingSaleId}
                onSelectPurchase={setViewingPurchaseId}
              />
            </div>
          </div>
        )}
      </div>

      <Modal
        open={modalOpen}
        onOpenChange={onOpenChange}
        title={t("parties:addParty")}
        footer={
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t("common:cancel")}
            </Button>
            <Button
              onClick={handleSubmit((values) => createMutation.mutate(values))}
              isLoading={createMutation.isPending}
            >
              {t("common:save")}
            </Button>
          </>
        }
      >
        <form className="flex flex-col gap-4" onSubmit={handleSubmit((values) => createMutation.mutate(values))}>
          <Input label={t("parties:form.name")} required {...register("name")} error={errors.name?.message} />
          <Input label={t("parties:form.phone")} {...register("phone")} error={errors.phone?.message} />
          <Select
            label={t("parties:form.type")}
            required
            value={watch("type")}
            onValueChange={(value) => setValue("type", value as CreatePartyInput["type"])}
            options={[
              { value: "customer", label: t("parties:form.customer") },
              { value: "supplier", label: t("parties:form.supplier") },
            ]}
          />
          <Input
            label={t("parties:form.openingBalance")}
            type="number"
            step="0.01"
            {...register("openingBalance", { valueAsNumber: true })}
            error={errors.openingBalance?.message}
            hint={t("parties:form.openingBalanceHint")}
          />
        </form>
      </Modal>

      <PaymentModal direction={paymentDirection} party={selectedParty} onClose={() => setPaymentDirection(null)} />
      <EditPaymentDrawer entry={editingEntry} partyId={selectedPartyId} onClose={() => setEditingEntry(null)} />
      <SaleDetailDrawer saleId={viewingSaleId} onClose={() => setViewingSaleId(null)} />
      <PurchaseDetailDrawer purchaseId={viewingPurchaseId} onClose={() => setViewingPurchaseId(null)} />
    </div>
  );
}
