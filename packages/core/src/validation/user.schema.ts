import { z } from "zod";
import { USER_ROLES } from "@business-suite/types";

export const createUserSchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().optional(),
  role: z.enum(USER_ROLES),
  branchId: z.string().min(1).optional(),
  pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4-6 digits"),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const verifyUserPinSchema = z.object({
  userId: z.string().min(1),
  pin: z.string().min(1),
});

export type VerifyUserPinInput = z.infer<typeof verifyUserPinSchema>;
