import { z } from "zod";

export const createWarehouseSchema = z.object({
  name: z.string().trim().min(1, "Warehouse name is required"),
  branchId: z.string().min(1).optional(),
  address: z.string().trim().optional(),
});

export type CreateWarehouseInput = z.infer<typeof createWarehouseSchema>;
