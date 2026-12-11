import { Minus, Plus } from "lucide-react";
import { cn } from "@business-suite/ui";

/** − quantity +, from 1 (the register's cart, a bill's line on a phone). `decimals`: part quantities too (1.5 kg). */
export function QtyStepper({
  value,
  onChange,
  labels,
  id,
  decimals,
  className,
}: {
  value: number;
  onChange: (qty: number) => void;
  labels: { qty: string; less: string; more: string };
  id?: string;
  decimals?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center rounded-lg border border-neutral-300 bg-white", className)}>
      <button
        type="button"
        onClick={() => onChange(value - 1)}
        disabled={value <= 1}
        aria-label={labels.less}
        className="flex h-10 w-10 items-center justify-center text-neutral-600 hover:text-neutral-900 disabled:opacity-40"
      >
        <Minus className="h-4 w-4" aria-hidden="true" />
      </button>
      <input
        id={id}
        type="number"
        inputMode={decimals ? "decimal" : "numeric"}
        min={1}
        step={decimals ? "any" : 1}
        value={value}
        onChange={(e) => {
          const typed = Number(e.target.value);
          onChange((decimals ? typed : Math.floor(typed)) || 1);
        }}
        // A mouse wheel over the box must never change the quantity.
        onWheel={(e) => e.currentTarget.blur()}
        onFocus={(e) => e.currentTarget.select()}
        aria-label={labels.qty}
        className="h-10 w-14 border-x border-neutral-200 bg-transparent text-center text-body tabular-nums focus-visible:outline-none max-md:text-[16px]"
      />
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        aria-label={labels.more}
        className="flex h-10 w-10 items-center justify-center text-neutral-600 hover:text-neutral-900"
      >
        <Plus className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
