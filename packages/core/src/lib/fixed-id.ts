import { createHash } from "node:crypto";

/**
 * The same UUID-shaped id on every till for a row the app creates by itself (a starter tax type,
 * a system account): when two tills create it offline, sync merges them instead of duplicating.
 */
export function fixedId(namespace: string, businessId: string, key: string): string {
  const h = createHash("sha256").update(`${namespace}:${businessId}:${key}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * The ledger row that undoes another one. A row is undone once at most, and its undo has the same
 * id on every device: when two of them delete the same entry offline, sync merges the undos.
 */
export const reversalOf = (businessId: string, rowId: string) => ({
  id: fixedId("reversal", businessId, rowId),
  refType: "reversal" as const,
  refId: rowId,
});
