import { and, eq, isNull, ne, sql, type SQL } from "drizzle-orm";
import { itemPackings, items, currentDeviceCode, FIRST_DEVICE_CODE, type DbClient } from "@business-suite/db";

/** Codes match whatever the case ("tc-12" = "TC-12"), the same on SQLite and MariaDB. */
export const sameCode = (column: SQL | typeof items.sku | typeof itemPackings.barcode, code: string) =>
  sql`lower(${column}) = ${code.trim().toLowerCase()}`;

/**
 * Who already uses this code: an item's own code or a pack's barcode (deleted items and
 * archived packs don't count). `exceptItem` skips that item's own code (saving it unchanged);
 * `exceptPacksOf` skips that item's packs (a pack checked against its siblings elsewhere).
 */
export async function codeOwner(
  tx: DbClient,
  businessId: string,
  code: string,
  { exceptItem, exceptPacksOf }: { exceptItem?: string; exceptPacksOf?: string } = {},
): Promise<string | null> {
  const [item] = await tx
    .select({ name: items.name })
    .from(items)
    .where(
      and(
        eq(items.businessId, businessId),
        sameCode(items.sku, code),
        isNull(items.deletedAt),
        exceptItem ? ne(items.id, exceptItem) : undefined,
      ),
    )
    .limit(1);
  if (item) return item.name;
  const [pack] = await tx
    .select({ name: items.name })
    .from(itemPackings)
    .innerJoin(items, eq(items.id, itemPackings.itemId))
    .where(
      and(
        eq(itemPackings.businessId, businessId),
        sameCode(itemPackings.barcode, code),
        isNull(itemPackings.archivedAt),
        isNull(items.deletedAt),
        exceptPacksOf ? ne(itemPackings.itemId, exceptPacksOf) : undefined,
      ),
    )
    .limit(1);
  return pack?.name ?? null;
}

/** Refuses a code another item (or another item's pack) already has: a scan must find one item. */
export async function checkItemCodeFree(tx: DbClient, businessId: string, code: string, itemId?: string) {
  const owner = await codeOwner(tx, businessId, code, { exceptItem: itemId });
  if (owner) throw new Error(`Code ${code.trim()} is already on ${owner}. Use another code.`);
}

/** First number "Make code" gives: short enough to say and type, never fewer than 4 digits. */
const FIRST_CODE = 1001;

/**
 * The code "Make code" suggests: the first free short number from 1001 up (1001, 1002…). The
 * first till uses plain numbers; any other till puts its letter in front (B1001), so tills working
 * offline never make the same code. Numbers already used, typed by hand or on a deleted item, are
 * skipped, never reused; a long typed code (a packet's barcode, 5543) doesn't move the count on.
 */
export async function nextItemCode(tx: DbClient, businessId: string): Promise<string> {
  const device = currentDeviceCode();
  const prefix = device === FIRST_DEVICE_CODE ? "" : device;
  const pattern = new RegExp(`^${prefix.replace(/[^A-Za-z0-9]/g, "")}0*(\\d{1,9})$`, "i");
  const codes = await tx
    .select({ code: items.sku })
    .from(items)
    .where(and(eq(items.businessId, businessId), sql`${items.sku} is not null`));
  const used = new Set<number>();
  for (const { code } of codes) {
    const match = code && pattern.exec(code.trim());
    if (match) used.add(Number(match[1]));
  }
  let next = FIRST_CODE;
  while (used.has(next)) next++;
  return `${prefix}${next}`;
}
