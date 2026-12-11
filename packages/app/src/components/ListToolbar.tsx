import * as React from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, ChevronDown, Search, X, type LucideIcon } from "lucide-react";
import {
  BottomSheet,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  cn,
  useIsPhone,
} from "@business-suite/ui";
import { PERIOD_PRESETS, presetRange } from "@business-suite/core/client";
import { PAYMENT_STATUSES, type PaymentStatus } from "@business-suite/types";
import {
  dateInputValue,
  formatDateLabel,
  parseDateInputStart,
  withRangeEnd,
  withRangeStart,
  type DateRange,
} from "../lib/date-range";
import { useFinancialYearStartMonth } from "../lib/use-financial-year";

const CloseFilter = React.createContext<() => void>(() => {});

/** Closes the open filter: for a pick that settles it (one area, a date preset). */
function useCloseFilter() {
  return React.useContext(CloseFilter);
}

/**
 * A filter button on a list's toolbar (Sales, Purchases): opens its choices in a menu, highlighted
 * while set. Phones: the choices open in a bottom sheet (plans/research/mobile-web.md); they apply
 * as they change, "Done" closes it.
 */
export function ToolbarFilter({
  label,
  title = label,
  active,
  count = 0,
  align = "start",
  icon: Icon,
  className = "w-64",
  children,
}: {
  label: string;
  /** Heads the phone sheet when the chip shows a pick instead ("Area" for "Saddar"). */
  title?: string;
  active?: boolean;
  /** How many choices are on (the "Filters" chip); shows as a badge and marks the chip active. */
  count?: number;
  align?: "start" | "end";
  icon?: LucideIcon;
  /** The dropdown's width. */
  className?: string;
  children: React.ReactNode;
}) {
  const { t } = useTranslation("common");
  const phone = useIsPhone();
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  const chip = (
    <Button
      variant="outline"
      size="sm"
      className={cn("shrink-0 whitespace-nowrap", (active || count > 0) && "border-accent-400 text-accent-700")}
      onClick={phone ? () => setOpen(true) : undefined}
    >
      {Icon && <Icon className="h-4 w-4" aria-hidden="true" />}
      {label}
      {count > 0 && <span className="rounded-full bg-accent-600 px-1.5 text-micro font-semibold text-white">{count}</span>}
      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
    </Button>
  );
  const choices = <CloseFilter.Provider value={close}>{children}</CloseFilter.Provider>;
  if (phone) {
    return (
      <>
        {chip}
        <BottomSheet open={open} onOpenChange={setOpen} title={title}>
          <div className="px-2 pb-2 pt-1">{choices}</div>
          <div className="px-2 pt-2">
            <Button className="h-12 w-full text-body font-semibold" onClick={close}>
              {t("done")}
            </Button>
          </div>
        </BottomSheet>
      </>
    );
  }
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>{chip}</DropdownMenuTrigger>
      <DropdownMenuContent align={align} className={cn("p-3", className)}>
        {choices}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The customer's or supplier's initial beside their name in a list. */
export function ContactAvatar({ name, fallback }: { name: string | null; fallback: string }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-caption font-medium text-neutral-600">
      {(name ?? fallback).charAt(0).toUpperCase()}
    </span>
  );
}

/** Checkbox choices inside a ToolbarFilter: toggles values in a set. */
export function CheckboxChoices<V extends string>({
  options,
  selected,
  onChange,
}: {
  options: readonly { value: V; label: string }[];
  selected: ReadonlySet<V>;
  onChange: (next: Set<V>) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      {options.map((o) => (
        <label key={o.value} className="flex items-center gap-2 text-body text-neutral-700">
          <input
            type="checkbox"
            className="accent-accent-600"
            checked={selected.has(o.value)}
            onChange={() => {
              const next = new Set(selected);
              if (next.has(o.value)) next.delete(o.value);
              else next.add(o.value);
              onChange(next);
            }}
          />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export const LIST_SORTS = ["newest", "oldest", "amountDesc", "amountAsc"] as const;
export type ListSort = (typeof LIST_SORTS)[number];

/** Pick one of several (sort order…) as a titled section of the "Filters" chip. */
export function RadioChoices<V extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onChange: (value: V) => void;
}) {
  return (
    <FilterSection label={label}>
      <div role="radiogroup" aria-label={label} className="flex flex-col gap-2">
        {options.map((o) => (
          <label key={o.value} className="flex items-center gap-2 text-body text-neutral-700">
            <input type="radio" className="accent-accent-600" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </FilterSection>
  );
}

/** A chip that picks one of several and shows the pick (Account ▾, Compare ▾, Area ▾). */
export function ChoiceFilter<V extends string>({
  label,
  options,
  value,
  onChange,
  icon,
  placeholder,
  active,
}: {
  /** What is being picked; heads the list and names the chip until something is picked. */
  label: string;
  options: readonly { value: V; label: string }[];
  value: V | "";
  onChange: (value: V) => void;
  icon?: LucideIcon;
  placeholder?: string;
  /** Marks the chip as filtering (e.g. an area other than "All areas"). */
  active?: boolean;
}) {
  const picked = options.find((o) => o.value === value);
  return (
    <ToolbarFilter
      label={picked?.label ?? placeholder ?? label}
      title={label}
      icon={icon}
      active={active}
      className="max-h-96 w-72 overflow-y-auto"
    >
      <PickOne label={label} options={options} value={value as V} onChange={onChange} />
    </ToolbarFilter>
  );
}

/** One pick settles the chip, so it closes. */
function PickOne<V extends string>(props: React.ComponentProps<typeof RadioChoices<V>>) {
  const close = useCloseFilter();
  return (
    <RadioChoices
      {...props}
      onChange={(value) => {
        props.onChange(value);
        close();
      }}
    />
  );
}

/** "📅 As of 08 Dec 2026": one day, for point-in-time reports (trial balance, own & owe). */
export function AsOfDate({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max?: number;
  onChange: (day: number) => void;
}) {
  return (
    <label className="flex h-9 items-center gap-2 rounded-full border border-neutral-200 bg-white px-3 text-body text-neutral-700 focus-within:ring-2 focus-within:ring-accent-100">
      <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="text-neutral-500">{label}</span>
      <input
        type="date"
        aria-label={label}
        value={dateInputValue(value)}
        max={max == null ? undefined : dateInputValue(max)}
        onChange={(e) => {
          const day = parseDateInputStart(e.target.value);
          if (day != null) onChange(day);
        }}
        className="bg-transparent text-neutral-900 focus:outline-none"
      />
    </label>
  );
}

/** Newest, oldest, or by amount. */
export function SortChoices({ value, onChange }: { value: ListSort; onChange: (sort: ListSort) => void }) {
  const { t } = useTranslation("common");
  return (
    <RadioChoices
      label={t("list.sort")}
      options={LIST_SORTS.map((s) => ({
        value: s,
        label: t(`list.sorts.${s}`),
      }))}
      value={value}
      onChange={onChange}
    />
  );
}

/** A titled group inside the "Filters" chip (Sort, Amount, View…). */
export function FilterSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-neutral-100 pt-3 first:border-t-0 first:pt-0 [&+&]:mt-3">
      <h3 className="text-caption font-medium text-neutral-500">{label}</h3>
      {children}
    </section>
  );
}

/** Paid, partly paid or unpaid. */
export function PaymentStatusFilter({
  value,
  onChange,
}: {
  value: ReadonlySet<PaymentStatus>;
  onChange: (next: Set<PaymentStatus>) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <ToolbarFilter label={t("list.status")} active={value.size > 0}>
      <CheckboxChoices
        options={PAYMENT_STATUSES.map((s) => ({
          value: s,
          label: t(`paymentStatus.${s}`),
        }))}
        selected={value}
        onChange={onChange}
      />
    </ToolbarFilter>
  );
}

/** The search box at the start of a toolbar: always visible, applied as you type (after a short pause). */
export function SearchBox({
  value,
  placeholder,
  onSearch,
  className,
}: {
  value: string;
  placeholder: string;
  onSearch: (text: string) => void;
  className?: string;
}) {
  const { t } = useTranslation("common");
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  React.useEffect(() => {
    if (draft.trim() === value) return;
    const timer = setTimeout(() => onSearch(draft.trim()), 300);
    return () => clearTimeout(timer);
  }, [draft, value, onSearch]);
  return (
    <div className={cn("relative w-full sm:min-w-44 sm:max-w-72 sm:flex-1", className)}>
      <Search
        className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400"
        aria-hidden="true"
      />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && onSearch(draft.trim())}
        className="h-9 w-full rounded-full border border-neutral-200 bg-white pe-8 ps-9 text-body text-neutral-900 placeholder:text-neutral-400 focus:border-accent-400 focus:outline-none focus:ring-2 focus:ring-accent-100 [&::-webkit-search-cancel-button]:hidden"
      />
      {draft && (
        <button
          type="button"
          aria-label={t("list.clearSearch")}
          onClick={() => {
            setDraft("");
            onSearch("");
          }}
          className="absolute end-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** The bill's date range (this month by default). */
/** "📅 This month ▾": quick picks (today … last financial year) or custom dates; names the pick, else the dates. */
export function DateRangeButton({ range, onChange }: { range: DateRange; onChange: (range: DateRange) => void }) {
  const { t } = useTranslation(["books", "common"]);
  const fyStartMonth = useFinancialYearStartMonth();
  const now = Date.now();
  const presets = PERIOD_PRESETS.map((preset) => ({
    preset,
    range: presetRange(preset, now, fyStartMonth),
  }));
  const picked = presets.find((p) => p.range.start === range.start && p.range.end === range.end);
  const label = picked
    ? t(`books:presets.${picked.preset}`)
    : `${formatDateLabel(range.start)} – ${formatDateLabel(range.end - 1)}`;
  return (
    <ToolbarFilter label={label} title={t("books:period")} icon={CalendarDays} className="w-72">
      <PresetGrid presets={presets} picked={picked?.preset} onChange={onChange} />
      <p className="mt-3 border-t border-neutral-100 pt-3 text-caption font-medium text-neutral-500">
        {t("books:presets.custom")}
      </p>
      <DateRangeFields range={range} onChange={onChange} className="mt-1 flex flex-col gap-2" />
    </ToolbarFilter>
  );
}

function PresetGrid({
  presets,
  picked,
  onChange,
}: {
  presets: { preset: (typeof PERIOD_PRESETS)[number]; range: DateRange }[];
  picked: string | undefined;
  onChange: (range: DateRange) => void;
}) {
  const { t } = useTranslation("books");
  const close = useCloseFilter();
  // A sheet on phones holds plain buttons; the desktop menu keeps menu items (arrow keys, closes on pick).
  const phone = useIsPhone();
  return (
    <div className="grid grid-cols-2 gap-1">
      {presets.map((p) => {
        const look = cn("px-2 py-1.5", p.preset === picked && "bg-accent-50 font-medium text-accent-700");
        const label = t(`presets.${p.preset}`);
        return phone ? (
          <button
            key={p.preset}
            type="button"
            aria-pressed={p.preset === picked}
            onClick={() => {
              onChange(p.range);
              close();
            }}
            className={cn("rounded text-start text-body text-neutral-700", look, "py-2.5")}
          >
            {label}
          </button>
        ) : (
          <DropdownMenuItem key={p.preset} onSelect={() => onChange(p.range)} className={look}>
            {label}
          </DropdownMenuItem>
        );
      })}
    </div>
  );
}

/** The From / To date inputs of a report's range (inclusive end date shown, exclusive end stored). */
export function DateRangeFields({
  range,
  onChange,
  className,
}: {
  range: DateRange;
  onChange: (range: DateRange) => void;
  className?: string;
}) {
  const { t } = useTranslation("reports");
  return (
    <div className={className}>
      <Input
        type="date"
        label={t("shell.from")}
        value={dateInputValue(range.start)}
        onChange={(e) => onChange(withRangeStart(range, e.target.value))}
      />
      <Input
        type="date"
        label={t("shell.to")}
        value={dateInputValue(range.end - 1)}
        onChange={(e) => onChange(withRangeEnd(range, e.target.value))}
      />
    </div>
  );
}
