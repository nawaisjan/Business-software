import { sqliteTable } from "drizzle-orm/sqlite-core";
import { foreignId } from "./_helpers";
import { devices } from "./devices";

/**
 * Desktop-only, one row: which of the business's devices this install is. Never synced, and not
 * in the MariaDB schema (the server knows a device from its token).
 */
export const thisDevice = sqliteTable("this_device", {
  deviceId: foreignId("device_id")
    .primaryKey()
    .references(() => devices.id),
});
