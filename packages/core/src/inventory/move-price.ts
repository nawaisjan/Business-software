import { toPaisa } from "@business-suite/types";

/**
 * Today's rates (plans/research/kiryana.md K1): a price (paisa) moved by `by` rupees or percent, then
 * rounded to the nearest `step` rupees (0: to the paisa). Never below 0.
 */
export function movedPrice(price: number, by: number, mode: "rs" | "pct", step: number): number {
  const raw = mode === "rs" ? price + toPaisa(by) : price * (1 + by / 100);
  const unit = step > 0 ? toPaisa(step) : 1;
  return Math.max(0, Math.round(raw / unit) * unit);
}
