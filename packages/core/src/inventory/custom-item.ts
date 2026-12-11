import { eq } from "drizzle-orm";
import { items } from "@business-suite/db";
import { fixedId } from "../lib/fixed-id";
import { insertRow, type Db } from "../lib/db";

/**
 * The shop's "Other item": what a custom line on a bill is sold as (Shopify's custom sale), so
 * every bill line still points at an item and reports stay whole. A service (no stock, no cost);
 * the line's own name ("Plastic bag") is kept on the line. The same id on every till, so tills
 * that make it offline merge into one.
 */
export const customItemId = (businessId: string) => fixedId("item", businessId, "custom-sale");

/** The "Other item" id, made the first time a custom line is sold. */
export async function ensureCustomItem(tx: Db, businessId: string): Promise<string> {
  const id = customItemId(businessId);
  const [row] = await tx.select({ id: items.id }).from(items).where(eq(items.id, id));
  if (!row) await insertRow(tx, items, { id, businessId, name: "Other item", salePrice: 0, isService: true });
  return id;
}
