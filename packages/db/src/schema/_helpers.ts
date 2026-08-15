import { text, integer } from "drizzle-orm/sqlite-core";

/**
 * IDs are client-generated UUIDs, never auto-increment integers.
 * Auto-increment PKs would collide the moment two offline devices each
 * create a row before syncing — see §7 (offline-first sync) in the brief.
 */
export const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());

export const foreignId = (name: string) => text(name);

/** Unix epoch milliseconds — sortable, timezone-free, safe for merging event logs from multiple devices. */
export const createdAt = () =>
  integer("created_at", { mode: "number" }).notNull().$defaultFn(() => Date.now());
