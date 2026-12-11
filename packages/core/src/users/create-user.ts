import { users, type DbClient } from "@business-suite/db";
import { createUserSchema, type CreateUserInput } from "../validation/user.schema";
import { hashPin } from "./pin-hash";
import { toSafeUser, type SafeUser } from "./types";
import { insertRow, withTransaction } from "../lib/db";
import { checkStaffBranch } from "./update-user";

export interface CreateUserContext {
  businessId: string;
}

export async function createUser(db: DbClient, ctx: CreateUserContext, rawInput: CreateUserInput): Promise<SafeUser> {
  const input = createUserSchema.parse(rawInput);

  const pinHash = await hashPin(input.pin);
  const user = await withTransaction(db, async (tx) => {
    await checkStaffBranch(tx, ctx.businessId, input.role, input.branchId);
    return insertRow(tx, users, {
      businessId: ctx.businessId,
      branchId: input.branchId,
      name: input.name,
      phone: input.phone,
      role: input.role,
      pinHash,
    });
  });
  return toSafeUser(user);
}
