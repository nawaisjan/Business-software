import { Trash2 } from "lucide-react";
import { roundQty } from "@business-suite/core/client";
import { PageHeader } from "../../components/PageHeader";

/** Title row of a return screen (with a step back when there is one) and its hint. */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  backLabel,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
}) {
  return (
    <>
      <PageHeader title={title} back={onBack ? { onClick: onBack, label: backLabel ?? "" } : undefined} />
      {subtitle && <p className="-mt-2 text-body text-neutral-500">{subtitle}</p>}
    </>
  );
}

/** A quantity between 0 and max: parts allowed (1.5 kg), the backend checks the item's unit. */
export function QtyInput({
  value,
  max,
  onChange,
  label,
}: {
  value: number;
  max: number;
  onChange: (qty: number) => void;
  label: string;
}) {
  return (
    <input
      type="number"
      min={0}
      max={max}
      step="any"
      inputMode="decimal"
      value={value}
      onChange={(e) => onChange(Math.min(max, Math.max(0, roundQty(Number(e.target.value) || 0))))}
      aria-label={label}
      className="h-9 w-20 rounded border border-neutral-300 px-2 text-end tabular-nums"
    />
  );
}

/** A rupee amount (refund price / cost) typed per unit; never negative. */
export function AmountInput({ value, onChange, label }: { value: number; onChange: (rupees: number) => void; label: string }) {
  return (
    <input
      type="number"
      min={0}
      step="any"
      value={value}
      onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
      aria-label={label}
      className="h-9 w-28 rounded border border-neutral-300 px-2 text-end tabular-nums"
    />
  );
}

export function RemoveLineButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="rounded p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-danger-600"
    >
      <Trash2 className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}
