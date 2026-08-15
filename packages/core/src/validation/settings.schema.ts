import { z } from "zod";
import { LANGUAGES, PRINTER_TYPES } from "@business-suite/types";

export const updateBusinessProfileSchema = z.object({
  name: z.string().trim().min(1, "Business name is required"),
  language: z.enum(LANGUAGES),
  currency: z.string().trim().min(1),
  printerPreference: z.enum(PRINTER_TYPES),
});

export type UpdateBusinessProfileInput = z.infer<typeof updateBusinessProfileSchema>;
