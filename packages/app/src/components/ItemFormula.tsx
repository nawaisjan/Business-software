import { cn } from "@business-suite/ui";
import { useFeature } from "../lib/features";

/**
 * A medicine's formula in small grey text under its name ("Paracetamol 500mg + Caffeine 65mg"), while the shop
 * tracks formulas (plans/research/shop-types.md, 1b). One line; the whole formula shows on hover.
 */
export function ItemFormula({ formula, className }: { formula: string | null; className?: string }) {
  const on = useFeature("trackFormula");
  if (!on || !formula) return null;
  return (
    <span className={cn("max-w-full truncate text-micro text-neutral-500", className)} title={formula}>
      {formula}
    </span>
  );
}
