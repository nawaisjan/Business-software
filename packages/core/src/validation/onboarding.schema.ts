import { z } from "zod";
import { LANGUAGES, ONBOARDING_BUSINESS_TYPES } from "@business-suite/types";
import { createUserSchema } from "./user.schema";

/** Optional shop details (onboarding step 3 and Settings): empty strings mean "not given". */
export const businessDetailsSchema = z.object({
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(200).optional(),
  ntn: z
    .string()
    .trim()
    .max(20)
    .regex(/^[0-9A-Za-z-]*$/, "NTN can only contain letters, digits and dashes")
    .optional(),
});

export const completeOnboardingSchema = businessDetailsSchema.extend({
  language: z.enum(LANGUAGES),
  businessName: z.string().trim().min(1, "Business name is required").max(80),
  businessType: z.enum(ONBOARDING_BUSINESS_TYPES),
  /** Base64 JPEG/PNG, already resized by the screen. */
  logo: z.string().min(1).optional(),
  owner: createUserSchema.pick({ name: true, pin: true }),
});

export type BusinessDetailsInput = z.infer<typeof businessDetailsSchema>;
export type CompleteOnboardingInput = z.infer<typeof completeOnboardingSchema>;
