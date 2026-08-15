import { z } from "zod";
import { PARTY_TYPES } from "@business-suite/types";

/**
 * Form-facing contract (rupees, human units) — shared verbatim between the Add Party
 * form (React Hook Form) and the IPC/API handler that persists it, so the two can never
 * silently drift apart. Money is converted to paisa at the persistence boundary, not here.
 */
export const createPartySchema = z.object({
  name: z.string().trim().min(1, "Name is required"),
  phone: z.string().trim().optional(),
  type: z.enum(PARTY_TYPES),
  address: z.string().trim().optional(),
  openingBalance: z.number().finite().default(0),
  creditLimit: z.number().positive().optional(),
});

export type CreatePartyInput = z.infer<typeof createPartySchema>;
