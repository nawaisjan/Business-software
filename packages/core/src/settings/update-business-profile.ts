import { eq } from "drizzle-orm";
import { businesses, type DbClient, type Business } from "@business-suite/db";
import {
  updateBusinessProfileSchema,
  type UpdateBusinessProfileInput,
} from "../validation/settings.schema";

export async function updateBusinessProfile(
  db: DbClient,
  businessId: string,
  rawInput: UpdateBusinessProfileInput,
): Promise<Business> {
  const input = updateBusinessProfileSchema.parse(rawInput);

  const [business] = await db
    .update(businesses)
    .set({
      name: input.name,
      language: input.language,
      currency: input.currency,
      printerPreference: input.printerPreference,
    })
    .where(eq(businesses.id, businessId))
    .returning();

  if (!business) {
    throw new Error("Business not found");
  }

  return business;
}
