import type { PickedItem } from "../components/ItemPicker";
import { withPack, type PackedLine } from "./line-packs";

/** One line of the Purchase draft (kept in the draft store under "purchase.lines"). */
export interface PurchaseLine extends PackedLine {
  rowId: string;
  itemId: string;
  name: string;
  unitCost: number; // rupees, per base unit
  unitId: string | null;
  unitName: string | null;
  /** The item's sales tax type (null = the shop's default; lines from before: unknown, the default). */
  taxTypeId?: string | null;
}

/** A new purchase line for a picked item, at its purchase price: qty in its base unit, or in the scanned pack. */
export function newPurchaseLine(item: PickedItem, qty = 1): PurchaseLine {
  const line: PurchaseLine = {
    rowId: crypto.randomUUID(),
    itemId: item.id,
    name: item.name,
    qty,
    displayQty: qty,
    unitCost: item.purchasePrice,
    unitId: item.unitId,
    unitName: item.unitName,
    packs: item.packs,
    packingId: null,
    taxTypeId: item.taxTypeId,
  };
  return item.packingId ? withPack(line, item.packingId) : line;
}
