import * as React from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Input } from "@business-suite/ui";
import { toPaisa } from "@business-suite/types";
import type { InvoiceDiscount } from "@business-suite/core/client";
import { dateInputValue, parseDateInputStart } from "../lib/date-range";
import { ToggleGroup } from "./ToggleGroup";

/** The bill's number and date, stacked at the top right of a bill (Sale, Purchase): label left, value right. */
export function BillMeta({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-2 max-sm:w-full sm:ms-auto">{children}</div>;
}

export function BillMetaRow({ label, htmlFor, children }: { label: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-end gap-3 max-sm:justify-between">
      <label htmlFor={htmlFor} className="text-body text-neutral-600">
        {label}
      </label>
      <div className="w-44">{children}</div>
    </div>
  );
}

/**
 * A bill's date (Sale, Purchase): today unless an older bill is being entered; never a future
 * day (the backend refuses that too). `value` is the date box's yyyy-mm-dd, or null for today.
 */
export function BillDateField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const today = dateInputValue(Date.now());
  return (
    <Input
      id={id}
      type="date"
      max={today}
      value={value ?? today}
      onChange={(e) => onChange(!e.target.value || e.target.value === today ? null : e.target.value)}
    />
  );
}

/**
 * When an unpaid khata bill should be paid (Sale): the bill date plus the customer's credit days
 * unless another day is picked. `value` is the picked yyyy-mm-dd, or null for that default.
 */
export function BillDueDateField({
  id,
  value,
  billDate,
  creditDays,
  onChange,
}: {
  id: string;
  value: string | null;
  /** The bill's yyyy-mm-dd, null = today. */
  billDate: string | null;
  creditDays: number;
  onChange: (value: string | null) => void;
}) {
  const from = billDate ?? dateInputValue(Date.now());
  const fallback = dateInputValue(billDateTimestamp(billDate) + creditDays * 86_400_000);
  return (
    <Input
      id={id}
      type="date"
      min={from}
      value={value ?? fallback}
      onChange={(e) => onChange(!e.target.value || e.target.value === fallback ? null : e.target.value)}
    />
  );
}

/** The timestamp a bill is saved with: now for today (keeps the order of today's bills), else the start of the chosen day. */
export function billDateTimestamp(value: string | null): number {
  return (value && parseDateInputStart(value)) || Date.now();
}

/** A discount on the whole bill as typed: a percent or a flat rupee amount. */
export interface BillDiscountValue {
  kind: "percent" | "flat";
  value: number | undefined;
}

export const NO_DISCOUNT: BillDiscountValue = { kind: "percent", value: undefined };

/** For calculateInvoiceTotals (paisa). */
export function discountForTotals(d: BillDiscountValue): InvoiceDiscount | undefined {
  if (!d.value) return undefined;
  return d.kind === "flat" ? { flatAmount: toPaisa(d.value) } : { percent: d.value };
}

/** For the save call (rupees): discountPercent or discountFlat. */
export function discountForSave(d: BillDiscountValue): { discountPercent?: number; discountFlat?: number } {
  if (!d.value) return {};
  return d.kind === "flat" ? { discountFlat: d.value } : { discountPercent: d.value };
}

/** Discount on the whole bill, in % or Rs; sits on the Discount row of BillTotals (Sale, Purchase). */
export function BillDiscountField({
  value,
  onChange,
}: {
  value: BillDiscountValue;
  onChange: (value: BillDiscountValue) => void;
}) {
  const { t } = useTranslation("common");
  return (
    <div className="flex items-center gap-1">
      <Input
        aria-label={t("billDiscount.label")}
        type="number"
        min={0}
        max={value.kind === "percent" ? 100 : undefined}
        step="0.01"
        placeholder="0"
        value={value.value ?? ""}
        onChange={(e) => onChange({ ...value, value: e.target.value === "" ? undefined : Number(e.target.value) })}
        className="h-9 w-24 text-end"
      />
      <ToggleGroup
        label={t("billDiscount.kind")}
        value={value.kind}
        onChange={(kind) => onChange({ ...value, kind })}
        className="flex gap-1"
        options={[
          { value: "percent", label: "%" },
          { value: "flat", label: t("billDiscount.rupees") },
        ]}
      />
    </div>
  );
}

/** Extra charges on a bill (delivery, packing): what for, and how much in rupees. */
export interface BillChargesValue {
  label: string;
  amount: number | undefined;
}

export const NO_CHARGES: BillChargesValue = { label: "", amount: undefined };

/** The Extra charges row's boxes in BillTotals (Sale, Purchase). */
export function BillChargesField({
  id,
  value,
  onChange,
  placeholder,
}: {
  /** The name box's id (to move the cursor into it). */
  id?: string;
  value: BillChargesValue;
  onChange: (value: BillChargesValue) => void;
  /** An example name for the charge ("Delivery" on a sale, "Cartage" on a purchase). */
  placeholder: string;
}) {
  const { t } = useTranslation("common");
  return (
    <div className="flex items-center gap-1">
      <Input
        id={id}
        aria-label={t("billCharges.name")}
        placeholder={placeholder}
        maxLength={40}
        value={value.label}
        onChange={(e) => onChange({ ...value, label: e.target.value })}
        className="h-9 w-32"
      />
      <Input
        aria-label={t("billCharges.amount")}
        type="number"
        min={0}
        step="0.01"
        placeholder="0"
        value={value.amount ?? ""}
        onChange={(e) => onChange({ ...value, amount: e.target.value === "" ? undefined : Number(e.target.value) })}
        className="h-9 w-24 text-end"
      />
    </div>
  );
}

/** "More options [F8] ⌄" under a bill's lines (Sale, Purchase): the less-used fields, folded away. */
export function MoreOptions({ open, onToggle, children }: { open: boolean; onToggle: () => void; children: React.ReactNode }) {
  const { t } = useTranslation("common");
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-1 self-start text-body text-accent-600 hover:text-accent-700"
        onClick={onToggle}
      >
        {t("moreOptions")} <span className="text-caption opacity-75 max-md:hidden">[F8]</span>
        {open ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
      </button>
      {open && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{children}</div>}
    </>
  );
}
