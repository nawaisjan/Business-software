import type { PartyType } from "@business-suite/types";

/** Customers and suppliers are two pages over the same khata list; "both" shows on both. */
export type PartyPage = "customer" | "supplier";
const PAGE_PATH: Record<PartyPage, string> = { customer: "/customers", supplier: "/suppliers" };

/** Where a party's khata opens (a "both" party opens under Customers). */
export const partyPath = (type: PartyType, partyId?: string) =>
  PAGE_PATH[type === "supplier" ? "supplier" : "customer"] + (partyId ? `?party=${encodeURIComponent(partyId)}` : "");
