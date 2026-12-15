import { toRupees } from "@business-suite/types";
import type { SalePrefill } from "../screens/SaleScreen";
import { editTenders } from "@business-suite/core/client";
import { linePacksOf } from "./line-packs";

/**
 * A posted sale as a filled-in Sale screen. "edit": saving replaces it (same day, due date, money
 * paid and all, see replaceSale in core). "copy" (Bring back, plans/research/bills.md "Deleted bills"): a
 * new bill for today with the same customer, items, prices, discount and charges, which names the
 * deleted bill it makes again. Returns null when the sale can't be found.
 */
export async function loadSalePrefill(
  sale: { id: string; invoiceNumber: string },
  mode: "edit" | "copy",
): Promise<SalePrefill | null> {
  const [detail, currentItems, units, allPacks, accounts] = await Promise.all([
    window.api.getSaleDetail(sale.id),
    window.api.listItems(),
    window.api.listUnits(),
    window.api.listItemPacks(),
    window.api.listAccounts({ forPayments: true }),
  ]);
  if (!detail) return null;
  const itemsById = new Map(currentItems.map((i) => [i.id, i]));
  const unitNameById = new Map(units.map((u) => [u.id, u.name]));
  const edit = mode === "edit";
  return {
    ...(edit
      ? {
          replacesSaleId: sale.id,
          replacesInvoiceNumber: sale.invoiceNumber,
          date: detail.date,
          dueDate: detail.dueDate,
          tenders: editTenders(detail, accounts),
          exchange: detail.exchangeReturn
            ? { returnId: detail.exchangeReturn.id, returnNumber: detail.exchangeReturn.number, amount: detail.exchangeCredit }
            : undefined,
        }
      : { remadeFrom: { saleId: sale.id, invoiceNumber: sale.invoiceNumber } }),
    // Discounts (the bill's, and each line's) come back as the rupees they were (a percent is kept as its amount).
    discount: detail.discount > 0 ? { kind: "flat", value: toRupees(detail.discount) } : undefined,
    charges: detail.charges > 0 ? { label: detail.chargesLabel ?? "", amount: toRupees(detail.charges) } : undefined,
    party:
      detail.partyId && detail.partyName
        ? {
            id: detail.partyId,
            name: detail.partyName,
            phone: detail.partyPhone,
            address: detail.partyAddress,
            strn: detail.partyStrn,
            advanceTax: detail.partyAdvanceTax ?? false,
          }
        : null,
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
        unitPrice: toRupees(l.unitPrice),
        unitId: current?.unitId ?? null,
        unitName,
        packs,
        packingId: pack?.packingId ?? null,
        taxTypeId: current?.taxTypeId ?? null,
        custom: l.lineName != null,
      };
    }),
  };
}
