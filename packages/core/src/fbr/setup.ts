import { and, eq } from "drizzle-orm";
import { businesses, sales, type DbClient } from "@business-suite/db";
import type { FbrEnv, FbrStatus } from "@business-suite/types";
import { updateRow, withTransaction } from "../lib/db";
import {
  fbrSaveKeySchema,
  fbrSetModeSchema,
  type FbrLookupInput,
  type FbrOption,
  type FbrSaveKeyInput,
  type FbrSetModeInput,
  type FbrSetup,
  type FbrTestResult,
} from "../validation/fbr.schema";
import type { FbrSender } from "./send";

/**
 * Where a business's PRAL keys live: only on the server (encrypted), never on a till or a screen.
 * The desktop has none, so its FBR setup calls are refused.
 */
export interface FbrKeyStore {
  /** The last four characters of each saved key. */
  saved(businessId: string): Promise<FbrSetup["keys"]>;
  /** Checks the key with FBR, then keeps it encrypted; returns its last four characters. */
  save(businessId: string, env: FbrEnv, key: string, userId: string | null): Promise<string>;
  remove(businessId: string, env: FbrEnv): Promise<void>;
  /** The address FBR must allow (this server's fixed IP); null = not set. */
  serverAddress: string | null;
}

/** What only the server has for FBR: the keys, the calls to FBR, its reference lists and the test log. */
export interface FbrServices {
  keys: FbrKeyStore;
  sender: FbrSender;
  /** One of FBR's reference lists, read with the shop's key (a copy is kept a day). */
  lookup(businessId: string, input: FbrLookupInput): Promise<FbrOption[]>;
  /** The latest result of each sandbox test this shop ran. */
  lastTests(businessId: string): Promise<FbrTestResult[]>;
}

export async function getFbrSetup(db: DbClient, businessId: string, fbr: FbrServices): Promise<FbrSetup> {
  const [shop] = await db.select({ mode: businesses.fbrMode }).from(businesses).where(eq(businesses.id, businessId));
  if (!shop) throw new Error("Business not found.");
  const [keys, tests] = await Promise.all([fbr.keys.saved(businessId), fbr.lastTests(businessId)]);
  return { mode: shop.mode, keys, serverAddress: fbr.keys.serverAddress, tests };
}

/** Saves a key once FBR accepts it; the first sandbox key starts testing. */
export async function saveFbrKey(
  db: DbClient,
  businessId: string,
  rawInput: FbrSaveKeyInput,
  fbr: FbrServices,
  userId: string | null,
) {
  const { env, key } = fbrSaveKeySchema.parse(rawInput);
  await fbr.keys.save(businessId, env, key, userId);
  const setup = await getFbrSetup(db, businessId, fbr);
  if (env !== "sandbox" || setup.mode !== "off") return setup;
  await updateRow(db, businesses, businessId, { fbrMode: "sandbox" });
  return { ...setup, mode: "sandbox" as const };
}

/** Removing the key in use also stops sending with it. */
export async function removeFbrKey(db: DbClient, businessId: string, env: FbrEnv, fbr: FbrServices) {
  const setup = await getFbrSetup(db, businessId, fbr);
  if (setup.mode === env) await updateRow(db, businesses, businessId, { fbrMode: "off" });
  await fbr.keys.remove(businessId, env);
  return getFbrSetup(db, businessId, fbr);
}

/** Switches FBR sending; sandbox and live each need their key saved first. */
export async function setFbrMode(
  db: DbClient,
  businessId: string,
  rawInput: FbrSetModeInput,
  fbr: FbrServices,
): Promise<FbrSetup> {
  const { mode } = fbrSetModeSchema.parse(rawInput);
  const { keys } = await getFbrSetup(db, businessId, fbr);
  if (mode !== "off" && !keys[mode])
    throw new Error(mode === "live" ? "Save your FBR production key first." : "Save your FBR sandbox key first.");
  await updateRow(db, businesses, businessId, { fbrMode: mode });
  return getFbrSetup(db, businessId, fbr);
}

const RESENDABLE: readonly FbrStatus[] = ["failed", "unknown"];

/**
 * Puts a bill back in line to send: after fixing what FBR refused, or after the owner checked FBR's
 * portal and found an "unknown" bill isn't there. Never a sent bill. An "unknown" bill already deleted
 * here has nothing to send: it is simply no longer for FBR (null).
 */
export async function resendFbrBill(db: DbClient, businessId: string, saleId: string): Promise<FbrStatus | null> {
  return withTransaction(db, async (tx) => {
    const [sale] = await tx
      .select({ status: sales.fbrStatus, voidedAt: sales.voidedAt })
      .from(sales)
      .where(and(eq(sales.id, saleId), eq(sales.businessId, businessId)));
    if (!sale) throw new Error("Sale not found.");
    const deleted = sale.voidedAt != null;
    if (deleted && sale.status !== "unknown") throw new Error("This bill was deleted.");
    if (!sale.status || !RESENDABLE.includes(sale.status))
      throw new Error("Only a bill FBR refused or didn't answer can be sent again.");
    return (await updateRow(tx, sales, saleId, { fbrStatus: deleted ? null : "pending", fbrError: null })).fbrStatus;
  });
}

/** An "unknown" bill the owner found on FBR's portal: saved with FBR's number, as if FBR had answered. */
export async function markFbrBillSent(
  db: DbClient,
  businessId: string,
  input: { saleId: string; fbrInvoiceNo: string },
): Promise<void> {
  const number = input.fbrInvoiceNo.trim().toUpperCase();
  if (!/^[0-9A-Z]{20,40}$/.test(number)) throw new Error("Enter FBR's invoice number as shown on FBR's portal.");
  await withTransaction(db, async (tx) => {
    const [sale] = await tx
      .select({ status: sales.fbrStatus })
      .from(sales)
      .where(and(eq(sales.id, input.saleId), eq(sales.businessId, businessId)));
    if (!sale) throw new Error("Sale not found.");
    if (sale.status !== "unknown") throw new Error("Only a bill FBR didn't answer can be marked as sent.");
    await updateRow(tx, sales, input.saleId, {
      fbrStatus: "sent",
      fbrError: null,
      fbrInvoiceNo: number,
      fbrQrData: number,
      fbrSentAt: Date.now(),
    });
  });
}
