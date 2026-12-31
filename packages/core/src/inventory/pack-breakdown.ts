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
  // In thousandths, so a pack with parts (22.5 Gaz, 1.1 Kg) splits exactly.
  const size = Math.round(Math.abs(qty) * 1000);
  const factor = Math.round((biggest?.factor ?? 0) * 1000);
  if (!biggest || size < factor) return null;
  const whole = Math.floor(size / factor);
  const rest = (size - whole * factor) / 1000;
  const text = `${whole} ${biggest.unitName}${rest ? ` ${rest}${unitName ? ` ${unitName}` : ""}` : ""}`;
  return qty < 0 ? `−${text}` : text;
}
