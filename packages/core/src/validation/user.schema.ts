import { z } from "zod";
import { USER_ROLES } from "@business-suite/types";

const newPin = z.string().regex(/^\d{4,6}$/, "PIN must be 4-6 digits");

export const createUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().optional(),
  role: z.enum(USER_ROLES),
  branchId: z.string().min(1).optional(),
  pin: newPin,
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const verifyUserPinSchema = z.object({
  userId: z.string().min(1),
  pin: z.string().min(1),
});

export type VerifyUserPinInput = z.infer<typeof verifyUserPinSchema>;

/** Any user, logged in: their current PIN, then the new one. */
export const changePinSchema = z.object({ currentPin: z.string().min(1), newPin });
export type ChangePinInput = z.infer<typeof changePinSchema>;

/** The owner sets a new PIN for someone who forgot theirs. */
export const resetPinSchema = z.object({ userId: z.string().min(1), newPin });
export type ResetPinInput = z.infer<typeof resetPinSchema>;

/** The owner forgot their PIN: their recovery code and a new PIN. */
export const recoverPinSchema = z.object({ userId: z.string().min(1), code: z.string().min(1), newPin });
export type RecoverPinInput = z.infer<typeof recoverPinSchema>;
