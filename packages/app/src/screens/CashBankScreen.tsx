import * as React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  Plus,
  ArrowLeftRight,
  Scale,
  Pencil,
  Archive,
  ChevronDown,
  ChevronRight,
  ListFilter,
  HandCoins,
  Trash2,
} from "lucide-react";
import { Button, Card, EmptyState, Skeleton, Stat, STAT_CELL, StatCard, cn, useIsPhone, useToast } from "@business-suite/ui";
import { formatMoney, type AccountType } from "@business-suite/types";
import { MONEY_BOOK_TYPES, type MoneyBookType } from "@business-suite/core/client";
import type { AccountWithBalance } from "@business-suite/core";
import { invalidateBusinessData } from "../lib/invalidate";
import { useErrorToast } from "../lib/use-error-toast";
import { QueryView } from "../components/QueryStates";
import { useCan } from "../lib/use-can";
import { getThisMonthRange, type DateRange } from "../lib/date-range";
import type { TableFormat } from "../lib/spreadsheet";
import { MoreMenu, PageHeader, type PageTab, type PrimaryAction } from "../components/PageHeader";
import { ChoiceFilter, DateRangeButton, SearchBox } from "../components/ListToolbar";
import { BranchFilter, useBranchView } from "../components/BranchFilter";
import { ExportMenu } from "../components/ExportMenu";
import { MoneyModal } from "./cash-bank/MoneyModal";
import { ACCOUNT_ICONS, AccountModal, CloseAccountDialog, MoveMoneyModal } from "./cash-bank/AccountDialogs";
import { MoneyBookTable, downloadMoneyBook, type MoneyBookFilters } from "./cash-bank/MoneyBook";
import { DeletedMoneyEntries } from "./cash-bank/DeletedMoneyEntries";
import { DeletedViewNote, useDeletedView } from "../components/DeletedView";

export type CashBankTab = "cash" | "bank" | "loans";

const ALL = "";
/** Which accounts each money tab holds; Loans is every account's loan money. */
const TAB_ACCOUNT_TYPES: Record<Exclude<CashBankTab, "loans">, AccountType[]> = { cash: ["cash"], bank: ["bank", "wallet"] };
const TAB_PATHS: Record<CashBankTab, string> = { cash: "/cash-bank", bank: "/cash-bank/bank", loans: "/cash-bank/loans" };
/** The book's Type filter on a money tab: loans have their own tab. */
const BOOK_TYPES = MONEY_BOOK_TYPES.filter((k) => k !== "loans");

function useCashBankTabs(): PageTab[] {
  const { t } = useTranslation("cashBank");
  return (["cash", "bank", "loans"] as const).map((tab) => ({ to: TAB_PATHS[tab], label: t(`tabs.${tab}`) }));
}

/** One account in the strip: name, kind, balance now. The cell opens its statement; ⋯ edits or closes it. */
function AccountCell({
  account,
  canManage,
  onEdit,
  onClose,
}: {
  account: AccountWithBalance;
  canManage: boolean;
  onEdit: (account: AccountWithBalance) => void;
  onClose: (account: AccountWithBalance) => void;
}) {
  const { t } = useTranslation("cashBank");
  const canSeeStatement = useCan("reports.view");
  const stat = (
    <Stat
      label={account.name}
      value={formatMoney(account.balance)}
      tone={account.balance < 0 ? "negative" : "neutral"}
      detail={[t(`accountForm.${account.type}`), account.accountNumber].filter(Boolean).join(" · ")}
      className={canManage ? "pe-12" : undefined}
    />
  );
  return (
    <div className="relative flex flex-col">
      {canSeeStatement ? (
        <Link
          to={`/cash-bank/${account.id}`}
          aria-label={t("statement.openFor", { name: account.name })}
          className={cn(STAT_CELL, "flex-1")}
        >
          {stat}
        </Link>
      ) : (
        stat
      )}
      {canManage && (
        <div className="absolute end-3 top-3">
          <MoreMenu
            quiet
            label={t("accountMenu", { name: account.name })}
            items={[
              { label: t("edit"), icon: Pencil, onSelect: () => onEdit(account) },
              account.type !== "cash" && { label: t("close.action"), icon: Archive, onSelect: () => onClose(account) },
            ]}
          />
        </div>
      )}
    </div>
  );
}

/** Closed accounts, folded away: kept for history, each can be reopened. */
function ClosedAccounts({
  accounts,
  canManage,
  shown,
  onToggle,
}: {
  accounts: AccountWithBalance[];
  canManage: boolean;
  shown: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation("cashBank");
  const queryClient = useQueryClient();
  const toast = useToast();
  const showError = useErrorToast();
  const canSeeStatement = useCan("reports.view");
  const reopen = useMutation({
    mutationFn: (id: string) => window.api.closeAccount({ id, closed: false }),
    onSuccess: (account) => {
      invalidateBusinessData(queryClient);
      toast.success(t("reopen.done", { name: account.name }));
    },
    onError: (e) => showError(e),
  });
  if (accounts.length === 0) return null;
  return (
    <div id="closed-accounts" className="flex flex-col gap-2">
      <Button variant="ghost" size="sm" className="self-start" aria-expanded={shown} onClick={onToggle}>
        {shown ? (
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
        )}
        {t("closedAccounts", { count: accounts.length })}
      </Button>
      {shown && (
        <Card className="flex flex-col divide-y divide-neutral-100 p-0">
          {accounts.map((account) => {
            const Icon = ACCOUNT_ICONS[account.type];
            return (
              <div key={account.id} className="flex items-center gap-3 px-4 py-3">
                <Icon className="h-4 w-4 text-neutral-400" aria-hidden="true" />
                <span className="flex-1 text-body text-neutral-700">{account.name}</span>
                <span className="text-body tabular-nums text-neutral-500">{formatMoney(account.balance)}</span>
                {canSeeStatement && (
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/cash-bank/${account.id}`} aria-label={t("statement.openFor", { name: account.name })}>
                      {t("statement.button")}
                    </Link>
                  </Button>
                )}
                {canManage && (
                  <Button
                    variant="outline"
                    size="sm"
                    isLoading={reopen.isPending && reopen.variables === account.id}
                    onClick={() => reopen.mutate(account.id)}
                  >
                    {t("reopen.action")}
                  </Button>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}

const CARDS_SKELETON = <Skeleton className="h-28 w-full rounded-xl" />;

/** Accounts and loans: a strip of cells, 2 across on a tablet, 4 on a wide screen. */
const CELLS = "sm:grid-cols-2 lg:grid-cols-4";

/** The three figures on top of a tab: what there is now, and what came in and went out in the period. */
function Summary({
  now,
  nowLabel,
  inLabel,
  outLabel,
  totals,
}: {
  now: number;
  nowLabel: string;
  inLabel: string;
  outLabel: string;
  totals?: { totalIn: number; totalOut: number };
}) {
  return (
    <StatCard className="max-sm:grid-cols-2 sm:grid-cols-3">
      <Stat tile label={nowLabel} value={formatMoney(now)} size="lg" className="max-sm:col-span-2" />
      <Stat tile label={inLabel} value={totals ? formatMoney(totals.totalIn) : "…"} />
      <Stat tile label={outLabel} value={totals ? formatMoney(totals.totalOut) : "…"} />
    </StatCard>
  );
}

/**
 * Cash & Bank (plans/research/cash-bank.md), three tabs alike: Cash (each branch's drawer), Bank &
 * wallets, Loans. Each shows what there is now and what moved in the period, the accounts (a card
 * opens its statement, with the balance after every entry), and that tab's own money book.
 */
export function CashBankScreen({ tab }: { tab: CashBankTab }) {
  const { t } = useTranslation(["cashBank", "common"]);
  const showError = useErrorToast();
  const tabs = useCashBankTabs();
  const canSetStart = useCan("accounting.manage");
  const canManage = useCan("accounts.manage");
  const [range, setRange] = React.useState<DateRange>(getThisMonthRange);
  const [search, setSearch] = React.useState("");
  const [type, setType] = React.useState<MoneyBookType | typeof ALL>(ALL);
  const [moneyOpen, setMoneyOpen] = React.useState(false);
  /** The account form: null = closed, "new" = add, else the account being edited. */
  const [form, setForm] = React.useState<AccountWithBalance | "new" | null>(null);
  const [closing, setClosing] = React.useState<AccountWithBalance | null>(null);
  const [move, setMove] = React.useState<{ fromId?: string } | null>(null);
  const [closedShown, setClosedShown] = React.useState(false);
  // ⋯ → Deleted entries (plans/research/bills.md "Deleted bills").
  const deletedView = useDeletedView();

  // Loans belong to the whole shop; cash and banks follow the branch picker.
  const { branchId: pickedBranch } = useBranchView();
  const branchId = tab === "loans" ? undefined : pickedBranch;
  const accountTypes = tab === "loans" ? undefined : TAB_ACCOUNT_TYPES[tab];

  // The page shows closed accounts too; pickers elsewhere ask for open ones only.
  const accountsQuery = useQuery({
    queryKey: ["accounts", "with-closed", pickedBranch],
    queryFn: () => window.api.listAccounts({ includeClosed: true, branchId: pickedBranch }),
  });
  const accounts = accountsQuery.data ?? [];
  const allOpen = accounts.filter((a) => a.archivedAt == null);
  const tabAccounts = accountTypes ? accounts.filter((a) => accountTypes.includes(a.type)) : [];
  const openAccounts = tabAccounts.filter((a) => a.archivedAt == null);
  const closedAccounts = tabAccounts.filter((a) => a.archivedAt != null);
  const { data: loans = [] } = useQuery({ queryKey: ["loans"], queryFn: () => window.api.listLoans(), enabled: tab === "loans" });

  // The tab's own money, before the search and type filters: for the figures on top.
  const tabBook = {
    start: range.start,
    end: range.end,
    branchId,
    accountTypes,
    type: tab === "loans" ? ("loans" as const) : undefined,
  };
  const filters: MoneyBookFilters = { ...tabBook, search: search || undefined, ...(type ? { type } : {}) };
  const { data: totals } = useQuery({
    queryKey: ["accounts", "money-book", "totals", tabBook],
    queryFn: () => window.api.listMoneyBook({ ...tabBook, limit: 1 }),
  });

  async function handleExport(format: TableFormat) {
    try {
      await downloadMoneyBook(t, filters, format);
    } catch (error) {
      showError(error, t("common:feedback.loadErrorTitle"));
    }
  }

  function showClosed() {
    setClosedShown(true);
    requestAnimationFrame(() =>
      document.getElementById("closed-accounts")?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  }

  const noBanks = tab === "bank" && openAccounts.length === 0;
  const moneyLabel = t(
    tab === "loans" ? "cashBank:loans.button" : tab === "cash" ? "cashBank:money.cashButton" : "cashBank:money.button",
  );
  const primary: PrimaryAction | null =
    tab === "loans"
      ? { label: moneyLabel, onClick: () => setMoneyOpen(true), disabled: allOpen.length === 0 }
      : noBanks
        ? canManage
          ? { label: t("cashBank:addBank"), onClick: () => setForm("new") }
          : null
        : { label: moneyLabel, onClick: () => setMoneyOpen(true), disabled: openAccounts.length === 0 };
  // The tab's figures: over the list on wider screens, on the coloured band on phones.
  const isPhone = useIsPhone();
  const summary =
    tab === "loans" ? (
      <Summary
        now={loans.reduce((sum, l) => sum + l.owed, 0)}
        nowLabel={t("cashBank:summary.owed")}
        inLabel={t("cashBank:summary.borrowed")}
        outLabel={t("cashBank:summary.repaid")}
        totals={totals}
      />
    ) : (
      accountsQuery.data && (
        <Summary
          now={openAccounts.reduce((sum, a) => sum + a.balance, 0)}
          nowLabel={t(`cashBank:summary.${tab}Now`)}
          inLabel={t("cashBank:summary.in")}
          outLabel={t("cashBank:summary.out")}
          totals={totals}
        />
      )
    );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("cashBank:title")}
        tabs={tabs}
        search={
          !deletedView.on && <SearchBox value={search} placeholder={t("cashBank:book.searchPlaceholder")} onSearch={setSearch} />
        }
        toolbar={
          <>
            <DateRangeButton range={range} onChange={setRange} />
            {tab !== "loans" && <BranchFilter />}
            {tab !== "loans" && !deletedView.on && (
              <ChoiceFilter
                label={t("cashBank:book.type")}
                icon={ListFilter}
                active={!!type}
                value={type}
                onChange={setType}
                options={[
                  { value: ALL, label: t("cashBank:book.allTypes") },
                  ...BOOK_TYPES.map((k) => ({ value: k, label: t(`cashBank:book.types.${k}`) })),
                ]}
              />
            )}
          </>
        }
        actions={
          <>
            {!deletedView.on && <ExportMenu onExport={(format) => void handleExport(format)} />}
            <MoreMenu
              items={[
                allOpen.length >= 2 && {
                  label: t("cashBank:moveMoney.button"),
                  icon: ArrowLeftRight,
                  onSelect: () => setMove({}),
                },
                canManage && !noBanks && { label: t("cashBank:addBank"), icon: Plus, onSelect: () => setForm("new") },
                canSetStart && { label: t("cashBank:startingBalances"), icon: Scale, to: "/starting-balances" },
                closedAccounts.length > 0 && {
                  label: t("cashBank:closedAccounts", { count: closedAccounts.length }),
                  icon: Archive,
                  onSelect: showClosed,
                },
                deletedView.canSee &&
                  !deletedView.on && { label: t("cashBank:deleted.title"), icon: Trash2, onSelect: () => deletedView.show(true) },
              ]}
            />
          </>
        }
        primary={primary}
        summary={!deletedView.on && summary}
      />

      {deletedView.on ? (
        <>
          <DeletedViewNote
            note={t("cashBank:deleted.note")}
            backLabel={t("cashBank:deleted.back")}
            onBack={() => deletedView.show(false)}
          />
          <DeletedMoneyEntries range={range} branchId={branchId} accounts={allOpen} />
        </>
      ) : (
        <>
          {tab === "loans" ? (
            <>
              {!isPhone && summary}
              {loans.length === 0 ? (
                <EmptyState
                  icon={HandCoins}
                  title={t("cashBank:loans.emptyTitle")}
                  description={t("cashBank:loans.emptyDescription")}
                  action={
                    allOpen.length > 0 ? (
                      <Button size="sm" onClick={() => setMoneyOpen(true)}>
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        {t("cashBank:loans.button")}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <section aria-label={t("cashBank:tabs.loans")}>
                  <StatCard className={CELLS}>
                    {loans.map((l) => (
                      <Stat
                        key={l.id}
                        label={l.lender}
                        value={formatMoney(l.owed)}
                        detail={l.owed > 0 ? t("cashBank:loans.stillOwed") : t("cashBank:loans.paidOff")}
                      />
                    ))}
                  </StatCard>
                </section>
              )}
            </>
          ) : (
            <QueryView query={accountsQuery} loading={CARDS_SKELETON}>
              {() => (
                <>
                  {!isPhone && summary}
                  {noBanks ? (
                    <EmptyState
                      icon={ACCOUNT_ICONS.bank}
                      title={t("cashBank:cards.noBanksTitle")}
                      description={t("cashBank:cards.addFirstHint")}
                      action={
                        canManage ? (
                          <Button size="sm" onClick={() => setForm("new")}>
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            {t("cashBank:addBank")}
                          </Button>
                        ) : undefined
                      }
                    />
                  ) : (
                    <section aria-label={t("cashBank:cards.label")}>
                      <StatCard className={CELLS}>
                        {openAccounts.map((account) => (
                          <AccountCell
                            key={account.id}
                            account={account}
                            canManage={canManage}
                            onEdit={setForm}
                            onClose={setClosing}
                          />
                        ))}
                      </StatCard>
                    </section>
                  )}
                  <ClosedAccounts
                    accounts={closedAccounts}
                    canManage={canManage}
                    shown={closedShown}
                    onToggle={() => setClosedShown((v) => !v)}
                  />
                </>
              )}
            </QueryView>
          )}

          {!noBanks && !(tab === "loans" && loans.length === 0) && (
            <MoneyBookTable filters={filters} filtered={!!(search || type)} />
          )}
        </>
      )}

      {moneyOpen && (
        <MoneyModal
          open
          accounts={tab === "loans" ? allOpen : openAccounts}
          initialKind={tab === "loans" ? "loan_taken" : undefined}
          title={moneyLabel}
          onClose={() => setMoneyOpen(false)}
        />
      )}
      <AccountModal open={form != null} account={form === "new" ? null : form} onClose={() => setForm(null)} />
      <CloseAccountDialog
        account={closing}
        onClose={() => setClosing(null)}
        onMoveMoney={(account) => {
          setClosing(null);
          setMove({ fromId: account.id });
        }}
      />
      <MoveMoneyModal open={move != null} accounts={allOpen} fromId={move?.fromId} onClose={() => setMove(null)} />
    </div>
  );
}
