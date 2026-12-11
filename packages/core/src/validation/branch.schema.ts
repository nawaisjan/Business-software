import { z } from "zod";
import { USER_ROLES } from "@business-suite/types";

const name = (what: string) =>
  z.string().trim().min(1, `Enter the ${what}'s name`).max(60, `Keep the ${what}'s name under 60 characters`);
const address = z.string().trim().max(200, "Keep the address under 200 characters").optional();
const phone = z.string().trim().max(30, "Keep the phone number under 30 characters").optional();

const branchDetails = z.object({ name: name("branch"), address, phone });

/**
 * A new branch (plans/research/branches.md): it gets a shop and a cash drawer of its own. Adding the
 * second one may also give the first a clear name (`mainName`), in the same step.
 */
/** Which items a new branch sells: all (default), those of chosen categories, or none for now. */
export const newBranchItemsSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("all") }),
  z.object({ mode: z.literal("none") }),
  z.object({ mode: z.literal("categories"), categoryIds: z.array(z.string().min(1)).min(1, "Choose at least one category") }),
]);
export type NewBranchItems = z.infer<typeof newBranchItemsSchema>;

export const createBranchSchema = branchDetails.extend({
  mainName: z.string().trim().max(60, "Keep the branch's name under 60 characters").optional(),
  items: newBranchItemsSchema.default({ mode: "all" }),
});
export type CreateBranchInput = z.input<typeof createBranchSchema>;

export const updateBranchSchema = branchDetails.extend({ id: z.string().min(1) });
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;

/** Close a branch (kept for history) or reopen it. */
export const closeBranchSchema = z.object({ id: z.string().min(1), closed: z.boolean() });
export type CloseBranchInput = z.infer<typeof closeBranchSchema>;

/** A godown of a branch. */
export const createWarehouseSchema = z.object({ name: name("godown"), branchId: z.string().min(1), address });
export type CreateWarehouseInput = z.infer<typeof createWarehouseSchema>;

export const updateWarehouseSchema = z.object({ id: z.string().min(1), name: name("godown"), address });
export type UpdateWarehouseInput = z.infer<typeof updateWarehouseSchema>;

export const closeWarehouseSchema = z.object({ id: z.string().min(1), closed: z.boolean() });
export type CloseWarehouseInput = z.infer<typeof closeWarehouseSchema>;

/** Which branch a till (or browser) works for. */
export const setDeviceBranchSchema = z.object({ deviceId: z.string().min(1), branchId: z.string().min(1) });
export type SetDeviceBranchInput = z.infer<typeof setDeviceBranchSchema>;

/** Edit a staff member: name, phone, role, branch (null = all branches), switched on or off. */
export const updateUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1, "Name is required").max(60),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(USER_ROLES),
  branchId: z.string().min(1).nullable(),
  active: z.boolean(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

/** Whether one branch sells an item, and its own price there in rupees (null = the item's price). */
export const setItemBranchSchema = z.object({
  itemId: z.string().min(1),
  branchId: z.string().min(1),
  sold: z.boolean(),
  salePrice: z.number().nonnegative("Price can't be negative").nullable().optional(),
});
export type SetItemBranchInput = z.infer<typeof setItemBranchSchema>;

/** Whether branches without their own setting (new ones included) sell the item. */
export const setItemAllBranchesSchema = z.object({ itemId: z.string().min(1), allBranches: z.boolean() });
export type SetItemAllBranchesInput = z.infer<typeof setItemAllBranchesSchema>;
