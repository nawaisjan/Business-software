import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, foreignId } from "./_helpers";
import { businesses } from "./businesses";
import { branches } from "./branches";
import { USER_ROLES } from "@business-suite/types";

/** Staff accounts. Cashiers are scoped to one branch; owners/admins see the whole business. */
export const users = sqliteTable("users", {
  id: id(),
  businessId: foreignId("business_id").notNull().references(() => businesses.id),
  branchId: foreignId("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  phone: text("phone"),
  role: text("role", { enum: USER_ROLES }).notNull().default("cashier"),
  pinHash: text("pin_hash").notNull(),
  createdAt: createdAt(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
