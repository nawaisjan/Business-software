import * as React from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, UserPlus, UserRound } from "lucide-react";
import { Button, Input, Skeleton, cn, useDebouncedValue, useIsPhone } from "@business-suite/ui";
import { formatMoney, type PartyType } from "@business-suite/types";
import { LoadingBlock, QueryErrorState } from "./QueryStates";
import { NameAvatar } from "./NameAvatar";
import { PickerField, PickerNote, PickerRow, PickerSheet } from "./PickerSheet";

export interface PickedParty {
  id: string;
  name: string;
  phone?: string | null;
  address?: string | null;
  /** Days a khata bill may stay unpaid; null = the shop's default. */
  creditDays?: number | null;
  /** Customer, supplier or both (reports pick what to show by it). */
  type?: PartyType;
  /** For the live bill totals: an STRN means no further tax; advanceTax adds 236H. */
  strn?: string | null;
  advanceTax?: boolean;
}

interface PartyPickerProps {
  label: string;
  /** In a page header the field stands alone: the label is read out, not shown. */
  hideLabel?: boolean;
  noneLabel: string;
  value: PickedParty | null;
  onChange: (party: PickedParty | null) => void;
  /** Shown to staff who may add customers: opens Add customer with what was typed. */
  onAddNew?: (name: string) => void;
  /** Fills its panel (the register's bill) instead of a form field's width. */
  fullWidth?: boolean;
  /** Inside the box, at its end (a key hint); big screens only. */
  trailing?: React.ReactNode;
}

/** The parties matching what's typed, while the list is open. */
function usePartySearch(open: boolean) {
  const [search, setSearch] = React.useState("");
  const debouncedSearch = useDebouncedValue(search);
  const query = useQuery({
    queryKey: ["parties", "picker", debouncedSearch],
    queryFn: () => window.api.listParties(debouncedSearch || undefined),
    enabled: open,
    // Keep the previous matches visible while the next keystroke's results load.
    placeholderData: keepPreviousData,
  });
  return { search, setSearch, debouncedSearch, query, results: query.data ?? [] };
}

type PartyRow = NonNullable<ReturnType<typeof usePartySearch>["query"]["data"]>[number];
const toPicked = (party: PartyRow): PickedParty => ({
  id: party.id,
  name: party.name,
  phone: party.phone,
  address: party.address,
  creditDays: party.creditDays,
  type: party.type,
  strn: party.strn,
  advanceTax: party.advanceTax,
});

/** Shared by New Sale and Purchases — the "none selected" option's label is the only thing that differs. */
export function PartyPicker(props: PartyPickerProps) {
  return useIsPhone() ? <PhonePartyPicker {...props} /> : <DropdownPartyPicker {...props} />;
}

function DropdownPartyPicker({ label, hideLabel, noneLabel, value, onChange, onAddNew, fullWidth, trailing }: PartyPickerProps) {
  const { t } = useTranslation("parties");
  const [open, setOpen] = React.useState(false);
  const { search, setSearch, debouncedSearch, query, results } = usePartySearch(open);

  return (
    <div className={cn("relative", !fullWidth && "max-w-sm")}>
      <Input
        label={hideLabel ? undefined : label}
        aria-label={hideLabel ? label : undefined}
        placeholder={noneLabel}
        trailing={trailing}
        value={open ? search : (value?.name ?? "")}
        onFocus={() => {
          setOpen(true);
          setSearch("");
        }}
        onChange={(e) => setSearch(e.target.value)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <ul className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded border border-neutral-200 bg-white shadow-lg">
          <li>
            <button
              type="button"
              className="w-full px-3 py-2 text-start text-body text-neutral-700 hover:bg-accent-50"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
            >
              {noneLabel}
            </button>
          </li>
          {!query.data && query.isPending && (
            <li>
              <LoadingBlock className="flex flex-col gap-3 px-3 py-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-36" />
              </LoadingBlock>
            </li>
          )}
          {!query.data && query.isError && (
            <li onMouseDown={(e) => e.preventDefault()}>
              <QueryErrorState query={query} compact />
            </li>
          )}
          {query.data && results.length === 0 && debouncedSearch && (
            <li className="px-3 py-2 text-body text-neutral-500">{t("picker.noResults", { search: debouncedSearch })}</li>
          )}
          {results.map((party) => (
            <li key={party.id}>
              <button
                type="button"
                className="w-full px-3 py-2 text-start text-body hover:bg-accent-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(toPicked(party));
                  setOpen(false);
                }}
              >
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate">{party.name}</span>
                  {party.balance !== 0 && <BalanceText balance={party.balance} className="shrink-0 text-caption" />}
                </span>
              </button>
            </li>
          ))}
          {onAddNew && (
            <li className="border-t border-neutral-100">
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-start text-body font-medium text-accent-700 hover:bg-accent-50"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  onAddNew(search.trim());
                }}
              >
                <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {search.trim() ? t("picker.addNamed", { name: search.trim() }) : t("picker.addNew")}
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Phones: a box showing who's picked; tapping it opens a screen to search and pick from. */
function PhonePartyPicker({ label, noneLabel, value, onChange, onAddNew }: PartyPickerProps) {
  const { t } = useTranslation("parties");
  const [open, setOpen] = React.useState(false);
  const { search, setSearch, debouncedSearch, query, results } = usePartySearch(open);
  const choose = (party: PickedParty | null) => {
    onChange(party);
    setOpen(false);
  };
  return (
    <>
      <PickerField
        label={label}
        onClick={() => {
          setSearch("");
          setOpen(true);
        }}
      >
        {value ? (
          <>
            <NameAvatar name={value.name} className="h-7 w-7 text-micro" />
            <span className="truncate text-neutral-900">{value.name}</span>
          </>
        ) : (
          <span className="truncate text-neutral-500">{noneLabel}</span>
        )}
      </PickerField>
      <PickerSheet
        open={open}
        onOpenChange={setOpen}
        title={label}
        search={search}
        onSearch={setSearch}
        placeholder={t("picker.search")}
        autoFocus
        footer={
          onAddNew && (
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false);
                onAddNew(search.trim());
              }}
            >
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              <span className="truncate">
                {search.trim() ? t("picker.addNamed", { name: search.trim() }) : t("picker.addNew")}
              </span>
            </Button>
          )
        }
      >
        {!debouncedSearch && (
          <PickerRow
            start={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-500">
                <UserRound className="h-5 w-5" aria-hidden="true" />
              </span>
            }
            title={noneLabel}
            selected={!value}
            end={!value && <Check className="h-5 w-5 shrink-0 text-accent-700" aria-hidden="true" />}
            onClick={() => choose(null)}
          />
        )}
        {!query.data && query.isPending && <PickerNote>{t("common:loading")}</PickerNote>}
        {!query.data && query.isError && (
          <li>
            <QueryErrorState query={query} compact />
          </li>
        )}
        {query.data && results.length === 0 && debouncedSearch && (
          <PickerNote>{t("picker.noResults", { search: debouncedSearch })}</PickerNote>
        )}
        {results.map((party) => (
          <PickerRow
            key={party.id}
            start={<NameAvatar name={party.name} />}
            title={party.name}
            sub={[party.phone, party.area].filter(Boolean).join(" · ") || undefined}
            selected={value?.id === party.id}
            end={party.balance !== 0 && <BalanceText balance={party.balance} className="shrink-0 text-caption" />}
            onClick={() => choose(toPicked(party))}
          />
        ))}
      </PickerSheet>
    </>
  );
}

/** A khata balance in words: "You'll get Rs 480" (they owe the shop) or "You'll give Rs 120". */
export function BalanceText({ balance, className }: { balance: number; className?: string }) {
  const { t } = useTranslation("parties");
  if (balance === 0) return <span className={cn("text-neutral-500", className)}>{t("settled")}</span>;
  return (
    <span className={cn("tabular-nums", balance > 0 ? "text-success-700" : "text-danger-600", className)}>
      {t(balance > 0 ? "youWillGet" : "youWillGive")} {formatMoney(Math.abs(balance))}
    </span>
  );
}

/** Under a picked customer: their khata balance now (fresh after every save, same cache as the Customers page). */
export function PartyBalanceLine({ partyId }: { partyId: string }) {
  const { t } = useTranslation("parties");
  const { data: parties } = useQuery({ queryKey: ["parties", ""], queryFn: () => window.api.listParties(undefined) });
  const party = parties?.find((p) => p.id === partyId);
  if (!party) return null;
  return (
    <p className="text-caption text-neutral-500">
      {t("picker.khata")} <BalanceText balance={party.balance} className="font-medium" />
    </p>
  );
}
