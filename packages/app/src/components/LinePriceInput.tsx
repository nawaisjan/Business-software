import { cn } from "@business-suite/ui";

/** The price on one line of a bill's table: of what it's sold in (a carton's on a carton line), kept per base unit. */
export function LinePriceInput({
  price,
  factor,
  onPrice,
  label,
  title,
  warn,
}: {
  /** Rupees per base unit. */
  price: number;
  factor: number;
  onPrice: (price: number) => void;
  label: string;
  title?: string;
  /** Something to look at (under cost): amber, never blocked. */
  warn?: boolean;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      step="any"
      value={Math.round(price * factor * 100) / 100}
      onChange={(e) => onPrice(Math.max(0, Number(e.target.value) || 0) / factor)}
      // A mouse wheel over the box must never change the price.
      onWheel={(e) => e.currentTarget.blur()}
      onFocus={(e) => e.currentTarget.select()}
      aria-label={label}
      aria-invalid={warn}
      title={title}
      className={cn(
        "no-spinner h-8 w-full rounded-md border bg-white px-1.5 text-end text-body tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 max-md:h-10",
        warn ? "border-warning-500 text-warning-800" : "border-neutral-300",
      )}
    />
  );
}
