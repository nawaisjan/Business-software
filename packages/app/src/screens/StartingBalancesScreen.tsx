import * as React from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Plus, X } from "lucide-react";
import { Button, Card, Input, SkeletonCard, useToast } from "@business-suite/ui";
import { formatMoney, toPaisa, toRupees } from "@business-suite/types";
import type { StartingBalances } from "@business-suite/core";
import { QueryView } from "../components/QueryStates";
import { dateInputValue, parseDateInputStart } from "../lib/date-range";
import { invalidateBusinessData } from "../lib/invalidate";
import { ipcErrorMessage } from "../lib/errors";
import { MONEY_QUERY_KEYS } from "./cash-bank/MoneyModal";
import { PageHeader } from "../components/PageHeader";

/** Parties shown at once; the search finds the rest. */
const PARTY_LIMIT = 100;

/**
 * What the shop had and owed on the day it starts counting in the app (plans/research/accounting.md,
 * step 4c): cash and banks, khata, running loans. Stock comes from each item's opening stock. What's
 * left over is the owner's starting money. A change adds the difference; nothing is overwritten.
 */
export function StartingBalancesScreen() {
  const { t } = useTranslation("startingBalances");
  const query = useQuery({ queryKey: ["starting-balances"], queryFn: () => window.api.getStartingBalances() });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} back={{ to: "/cash-bank", label: t("common:backTo", { page: t("nav:cashBank") }) }} />
      <p className="-mt-2 max-w-3xl text-body text-neutral-600">{t("intro")}</p>
      <QueryView
        query={query}
        loading={
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }, (_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        }
      >
        {(data) => <StartingBalancesForm key={query.dataUpdatedAt} data={data} />}
      </QueryView>
    </div>
  );
}

type Amounts = Record<string, string>;
interface NewLoan {
  key: number;
  lender: string;
  amount: string;
}

const rupees = (paisa: number) => (paisa ? String(toRupees(paisa)) : "");
const paisa = (value: string | undefined) => toPaisa(Number(value) || 0);
const byId = <T extends { id: string; amount: number }>(rows: T[], sign = 1) =>
  Object.fromEntries(rows.map((r) => [r.id, rupees(sign * r.amount)]));

function StartingBalancesForm({ data }: { data: StartingBalances }) {
  const { t } = useTranslation(["startingBalances", "common"]);
  const toast = useToast();
  const queryClient = useQueryClient();
  // Suppliers are entered as what you owe them (stored as minus).
  const { customers, suppliers, initial } = React.useMemo(() => {
    const suppliers = data.parties.filter((p) => p.type === "supplier");
    const customers = data.parties.filter((p) => p.type !== "supplier");
    return {
      customers,
      suppliers,
      initial: {
        accounts: byId(data.accounts),
        customers: byId(customers),
        suppliers: byId(suppliers, -1),
        loans: byId(data.loans),
      },
    };
  }, [data]);
  const [asOf, setAsOf] = React.useState(() => dateInputValue(data.asOf));
  const [accounts, setAccounts] = React.useState<Amounts>(initial.accounts);
  const [customerAmounts, setCustomerAmounts] = React.useState<Amounts>(initial.customers);
  const [supplierAmounts, setSupplierAmounts] = React.useState<Amounts>(initial.suppliers);
  const [loans, setLoans] = React.useState<Amounts>(initial.loans);
  const [newLoans, setNewLoans] = React.useState<NewLoan[]>([]);

  const sum = (values: Amounts) => Object.values(values).reduce((s, v) => s + paisa(v), 0);
  const totals = {
    cash: sum(accounts),
    customers: sum(customerAmounts),
    suppliers: sum(supplierAmounts),
    stock: data.stockValue,
    loans: sum(loans) + newLoans.reduce((s, l) => s + paisa(l.amount), 0),
  };
  const ownerMoney = totals.cash + totals.customers - totals.suppliers + totals.stock - totals.loans;

  const changed = (now: Amounts, before: Amounts, sign = 1) =>
    Object.keys(now)
      .filter((id) => paisa(now[id]) !== paisa(before[id]))
      .map((id) => ({ id, amount: (sign * paisa(now[id])) / 100 }));
  const mutation = useMutation({
    mutationFn: () =>
      window.api.saveStartingBalances({
        asOf: parseDateInputStart(asOf) ?? data.asOf,
        accounts: changed(accounts, initial.accounts).map(({ id, amount }) => ({ accountId: id, amount })),
        parties: [...changed(customerAmounts, initial.customers), ...changed(supplierAmounts, initial.suppliers, -1)].map(
          ({ id, amount }) => ({
            partyId: id,
            amount,
          }),
        ),
        loans: [
          ...changed(loans, initial.loans).map(({ id, amount }) => ({ loanId: id, amount })),
          ...newLoans.filter((l) => l.lender.trim()).map((l) => ({ lender: l.lender.trim(), amount: paisa(l.amount) / 100 })),
        ],
      }),
    onSuccess: ({ changed: count }) => {
      invalidateBusinessData(queryClient);
      for (const queryKey of [["starting-balances"], ...MONEY_QUERY_KEYS]) void queryClient.invalidateQueries({ queryKey });
      toast.success(t("startingBalances:saved", { count }));
    },
  });
  const newLoanMissingName = newLoans.some((l) => !l.lender.trim() && paisa(l.amount));

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        if (!newLoanMissingName && !mutation.isPending) mutation.mutate();
      }}
    >
      <Input
        label={t("startingBalances:asOf")}
        hint={t("startingBalances:asOfHint")}
        type="date"
        required
        className="w-56"
        value={asOf}
        max={dateInputValue(Date.now())}
        onChange={(e) => setAsOf(e.target.value)}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title={t("startingBalances:cash.title")} hint={t("startingBalances:cash.hint")} total={totals.cash}>
          {data.accounts.map((a) => (
            <AmountRow
              key={a.id}
              label={a.name}
              value={accounts[a.id]}
              onChange={(v) => setAccounts((s) => ({ ...s, [a.id]: v }))}
            />
          ))}
        </Section>

        <Section title={t("startingBalances:loans.title")} hint={t("startingBalances:loans.hint")} total={totals.loans}>
          {data.loans.map((l) => (
            <AmountRow
              key={l.id}
              label={l.lender}
              min={0}
              value={loans[l.id]}
              onChange={(v) => setLoans((s) => ({ ...s, [l.id]: v }))}
            />
          ))}
          {newLoans.map((l) => (
            <div key={l.key} className="flex items-end gap-2">
              <Input
                label={t("startingBalances:loans.lender")}
                className="flex-1"
                maxLength={60}
                value={l.lender}
                error={!l.lender.trim() && paisa(l.amount) ? t("startingBalances:loans.lenderMissing") : undefined}
                onChange={(e) => setNewLoans((s) => s.map((x) => (x.key === l.key ? { ...x, lender: e.target.value } : x)))}
              />
              <Input
                label={t("startingBalances:amount")}
                className="w-40"
                type="number"
                min={0}
                step="any"
                value={l.amount}
                onChange={(e) => setNewLoans((s) => s.map((x) => (x.key === l.key ? { ...x, amount: e.target.value } : x)))}
              />
              <Button
                type="button"
                variant="ghost"
                aria-label={t("startingBalances:loans.remove")}
                onClick={() => setNewLoans((s) => s.filter((x) => x.key !== l.key))}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => setNewLoans((s) => [...s, { key: Date.now(), lender: "", amount: "" }])}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("startingBalances:loans.add")}
          </Button>
        </Section>

        <PartySection
          title={t("startingBalances:customers.title")}
          hint={t("startingBalances:customers.hint")}
          rows={customers}
          values={customerAmounts}
          onChange={setCustomerAmounts}
          total={totals.customers}
        />
        <PartySection
          title={t("startingBalances:suppliers.title")}
          hint={t("startingBalances:suppliers.hint")}
          rows={suppliers}
          values={supplierAmounts}
          onChange={setSupplierAmounts}
          total={totals.suppliers}
        />

        <Section title={t("startingBalances:stock.title")} hint={t("startingBalances:stock.hint")} total={totals.stock}>
          <Link to="/items" className="text-body font-medium text-accent-600 hover:text-accent-700 hover:underline">
            {t("startingBalances:stock.link")}
          </Link>
        </Section>
      </div>

      <Card className="flex flex-col gap-3">
        <dl className="flex flex-col gap-1 text-body">
          {(
            [
              ["cash", totals.cash, "+"],
              ["customers", totals.customers, "+"],
              ["suppliers", totals.suppliers, "−"],
              ["stock", totals.stock, "+"],
              ["loans", totals.loans, "−"],
            ] as const
          ).map(([key, value, sign]) => (
            <div key={key} className="flex justify-between gap-6">
              <dt className="text-neutral-600">{t(`startingBalances:${key}.title`)}</dt>
              <dd className="tabular-nums text-neutral-900">{`${sign} ${formatMoney(value)}`}</dd>
            </div>
          ))}
          <div className="mt-1 flex items-baseline justify-between gap-6 border-t border-neutral-200 pt-2">
            <dt className="font-medium text-neutral-900">{t("startingBalances:ownerMoney")}</dt>
            <dd className="text-headline tabular-nums text-neutral-900">{formatMoney(ownerMoney)}</dd>
          </div>
        </dl>
        <p className="text-caption text-neutral-500">{t("startingBalances:ownerMoneyHint")}</p>
        <div className="flex items-center justify-end gap-3">
          {mutation.error && (
            <p role="alert" className="text-caption text-danger-600">
              {ipcErrorMessage(mutation.error)}
            </p>
          )}
          <Button type="submit" disabled={newLoanMissingName} isLoading={mutation.isPending}>
            {t("startingBalances:save")}
          </Button>
        </div>
      </Card>
    </form>
  );
}

function Section({ title, hint, total, children }: { title: string; hint: string; total: number; children: React.ReactNode }) {
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-headline text-neutral-900">{title}</h2>
        <span className="text-body tabular-nums text-neutral-600">{formatMoney(total)}</span>
      </div>
      <p className="text-caption text-neutral-500">{hint}</p>
      {children}
    </Card>
  );
}

function AmountRow({
  label,
  value,
  onChange,
  min,
}: {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  min?: number;
}) {
  return (
    <label className="flex items-center justify-between gap-3">
      <span className="truncate text-body text-neutral-900">{label}</span>
      <Input
        aria-label={label}
        className="w-40"
        type="number"
        step="any"
        min={min}
        placeholder="0"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function PartySection({
  title,
  hint,
  rows,
  values,
  onChange,
  total,
}: {
  title: string;
  hint: string;
  rows: StartingBalances["parties"];
  values: Amounts;
  onChange: React.Dispatch<React.SetStateAction<Amounts>>;
  total: number;
}) {
  const { t } = useTranslation("startingBalances");
  const [search, setSearch] = React.useState("");
  const term = search.trim().toLowerCase();
  const matches = term ? rows.filter((r) => r.name.toLowerCase().includes(term)) : rows;
  return (
    <Section title={title} hint={hint} total={total}>
      {rows.length > 8 && (
        <Input aria-label={t("search")} placeholder={t("search")} value={search} onChange={(e) => setSearch(e.target.value)} />
      )}
      {rows.length === 0 && <p className="text-body text-neutral-500">{t("noParties")}</p>}
      <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
        {matches.slice(0, PARTY_LIMIT).map((p) => (
          <AmountRow key={p.id} label={p.name} value={values[p.id]} onChange={(v) => onChange((s) => ({ ...s, [p.id]: v }))} />
        ))}
      </div>
      {matches.length > PARTY_LIMIT && (
        <p className="text-caption text-neutral-500">{t("moreParties", { count: matches.length - PARTY_LIMIT })}</p>
      )}
    </Section>
  );
}
