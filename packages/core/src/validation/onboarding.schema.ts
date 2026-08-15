import { z } from "zod";
import { LANGUAGES, BUSINESS_TYPES } from "@business-suite/types";

export const completeOnboardingSchema = z.object({
  language: z.enum(LANGUAGES),
  businessName: z.string().trim().min(1, "Business name is required"),
  businessType: z.enum(BUSINESS_TYPES),
});

export type CompleteOnboardingInput = z.infer<typeof completeOnboardingSchema>;
