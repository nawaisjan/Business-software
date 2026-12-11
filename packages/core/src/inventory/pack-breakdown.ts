import type { ItemPack } from "./item-packings";

/**
 * Stock in the item's biggest pack and what's left over: 40 with Carton ×12 → "3 Carton 4 Piece".
 * Display only (stock is kept in base units); null when the item has no pack or less than one.
 */
export function packBreakdown(
  qty: number,
  itemId: string,
  unitName: string | null,
  packs: Pick<ItemPack, "itemId" | "unitName" | "factor">[],
): string | null {
  const biggest = packs
    .filter((p) => p.itemId === itemId)
    .reduce<(typeof packs)[number] | null>((b, p) => (!b || p.factor > b.factor ? p : b), null);
  const size = Math.abs(qty);
  if (!biggest || size < biggest.factor) return null;
  const whole = Math.floor(size / biggest.factor);
  const rest = size - whole * biggest.factor;
  const text = `${whole} ${biggest.unitName}${rest ? ` ${rest}${unitName ? ` ${unitName}` : ""}` : ""}`;
  return qty < 0 ? `−${text}` : text;
}
