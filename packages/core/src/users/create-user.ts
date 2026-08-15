import { users, type DbClient } from "@business-suite/db";
import { createUserSchema, type CreateUserInput } from "../validation/user.schema";
import { hashPin } from "./pin-hash";
import type { SafeUser } from "./types";

export interface CreateUserContext {
  businessId: string;
}

export async function createUser(db: DbClient, ctx: CreateUserContext, rawInput: CreateUserInput): Promise<SafeUser> {
  const input = createUserSchema.parse(rawInput);

  const [user] = await db
    .insert(users)
    .values({
      businessId: ctx.businessId,
      branchId: input.branchId,
      name: input.name,
      phone: input.phone,
      role: input.role,
      pinHash: hashPin(input.pin),
    })
    .returning();

  if (!user) {
    throw new Error("Failed to create user");
  }

  const { pinHash: _pinHash, ...safeUser } = user;
  return safeUser;
}
