import { toRupees } from "@business-suite/types";
import type { BatchInput } from "@business-suite/core/client";
import type { PickedItem } from "../components/ItemPicker";
import type { PickedParty } from "../components/PartyPicker";
import type { BillChargesValue } from "../components/BillFields";
import type { BillDiscountValue } from "./bill-discount";
import { linePacksOf, withPack, type PackedLine } from "./line-packs";

/** One line of the Purchase draft (kept in the draft store under "purchase.lines"). */
export interface PurchaseLine extends PackedLine {
  rowId: string;
  itemId: string;
  name: string;
  /** The line's own note; unset = none. */
  description?: string;
  /** The line's own discount, before the bill discount; unset = none. */
  discount?: BillDiscountValue;
  unitCost: number; // rupees, per base unit
  unitId: string | null;
  unitName: string | null;
  /** The item's sales tax type (null = the shop's default; lines from before: unknown, the default). */
  taxTypeId?: string | null;
  /** The item is kept per batch: the line needs the batch and expiry from the box (when the shop tracks them). */
  hasBatch?: boolean;
  batch?: BatchInput;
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
    hasBatch: item.hasBatch,
  };
  return item.packingId ? withPack(line, item.packingId) : line;
}

/** A purchase as a filled-in Purchase screen (carried in router state, written into the draft on arrival). */
export interface PurchasePrefill {
  party: PickedParty | null;
  billNumber: string;
  notes: string;
  lines: Omit<PurchaseLine, "rowId">[];
  discount?: BillDiscountValue;
  charges?: BillChargesValue;
  warehouseId?: string;
  /** Bring back: the deleted purchase this new one makes again (plans/research/bills.md "Deleted bills"). */
  remadeFromId: string;
}

/**
 * Bring back: a deleted purchase as a new one for today, with the same supplier, supplier's bill
 * number, items, costs, discount and charges. Null when it can't be found.
 */
export async function loadPurchasePrefill(purchaseId: string): Promise<PurchasePrefill | null> {
  const [detail, currentItems, units, allPacks] = await Promise.all([
    window.api.getPurchaseDetail(purchaseId),
    window.api.listItems(),
    window.api.listUnits(),
    window.api.listItemPacks(),
  ]);
  if (!detail) return null;
  const itemsById = new Map(currentItems.map((i) => [i.id, i]));
  const unitNameById = new Map(units.map((u) => [u.id, u.name]));
  return {
    remadeFromId: purchaseId,
    party: detail.partyId && detail.partyName ? { id: detail.partyId, name: detail.partyName, phone: detail.partyPhone } : null,
    billNumber: detail.billNumber ?? "",
    notes: detail.notes ?? "",
    warehouseId: detail.warehouseId ?? undefined,
    // The bill discount comes back as the rupees it was (a percent is kept as its amount).
    discount: detail.discount > 0 ? { kind: "flat", value: toRupees(detail.discount) } : undefined,
    charges: detail.charges > 0 ? { label: detail.chargesLabel ?? "", amount: toRupees(detail.charges) } : undefined,
    lines: detail.lines.map((l) => {
      const current = itemsById.get(l.itemId);
      const unitName = current?.unitId ? (unitNameById.get(current.unitId) ?? null) : null;
      const packs = linePacksOf(l.itemId, unitName, allPacks);
      // The same pack again if the item still has it; otherwise the base unit.
      const pack = packs.find((p) => p.factor === l.unitFactor && p.name === l.unitName && p.packingId);
      return {
        itemId: l.itemId,
        name: l.itemName,
        description: l.description ?? undefined,
        discount: l.itemDiscount > 0 ? { kind: "flat", value: toRupees(l.itemDiscount) } : undefined,
        qty: l.qty,
        displayQty: pack ? l.qty / pack.factor : l.qty,
        unitCost: toRupees(l.unitCost),
        unitId: current?.unitId ?? null,
        unitName,
        packs,
        packingId: pack?.packingId ?? null,
        taxTypeId: current?.taxTypeId ?? null,
        hasBatch: current?.hasBatch ?? false,
      };
    }),
  };
}
