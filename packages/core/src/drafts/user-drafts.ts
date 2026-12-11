import { and, eq } from "drizzle-orm";
import { userDrafts, type DbClient } from "@business-suite/db";
import { upsertRow } from "../lib/db";

/** Bump when the shape of draft values changes; older drafts are then discarded, not misread. */
export const DRAFTS_VERSION = 1;
/** A cart with hundreds of lines is a few KB; anything near this is a bug or abuse. */
export const MAX_DRAFTS_BYTES = 512 * 1024;

export type DraftValues = Record<string, unknown>;

export interface UserDraftsKey {
  businessId: string;
  userId: string;
}

function isPlainObject(value: unknown): value is DraftValues {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The user's saved drafts, or {} when none, from another version, or unreadable. */
export async function getUserDrafts(db: DbClient, key: UserDraftsKey): Promise<DraftValues> {
  const row = (await db
    .select({ version: userDrafts.version, data: userDrafts.data })
    .from(userDrafts)
    .where(and(eq(userDrafts.businessId, key.businessId), eq(userDrafts.userId, key.userId)))
    )[0];
  if (!row || row.version !== DRAFTS_VERSION) return {};
  try {
    const values: unknown = JSON.parse(row.data);
    return isPlainObject(values) ? values : {};
  } catch {
    return {};
  }
}

/**
 * Replaces the user's drafts (one row per business + user; an empty object deletes it).
 * Atomic like any SQLite write, so a power cut leaves either the old or the new drafts.
 */
export async function saveUserDrafts(db: DbClient, key: UserDraftsKey, values: unknown): Promise<void> {
  if (!isPlainObject(values)) throw new Error("Drafts must be an object.");
  const where = and(eq(userDrafts.businessId, key.businessId), eq(userDrafts.userId, key.userId));

  if (Object.keys(values).length === 0) {
    await db.delete(userDrafts).where(where);
    return;
  }

  const data = JSON.stringify(values);
  if (data.length > MAX_DRAFTS_BYTES) throw new Error("Drafts are too large to save.");

  const updatedAt = Date.now();
  await upsertRow(
    db,
    userDrafts,
    { businessId: key.businessId, userId: key.userId, version: DRAFTS_VERSION, data, updatedAt },
    [userDrafts.businessId, userDrafts.userId],
    { version: DRAFTS_VERSION, data, updatedAt },
  );
}
