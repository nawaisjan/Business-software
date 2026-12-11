import type { DbClient } from "@business-suite/db";
import { getProfitReport } from "./get-profit-report";

export interface ItemProfitSummary {
  unitsSold: number;
  totalSales: number;
  totalCost: number;
  profit: number;
  /** Units sold whose cost wasn't recorded at sale time (sales from before costing, or the
   * item had no cost then). Their cost is estimated at today's purchase price — the screen
   * says so whenever this is above 0. */
  unitsWithEstimatedCost: number;
}

export interface GetItemProfitSummaryInput {
  businessId: string;
  itemId: string;
  dateStart: number;
  dateEnd: number;
}

/** One item's slice of the profit report (same rules: see get-profit-report.ts). */
export async function getItemProfitSummary(db: DbClient, input: GetItemProfitSummaryInput): Promise<ItemProfitSummary> {
  const { items, summary } = await getProfitReport(db, input);
  const row = items[0];
  return {
    unitsSold: row?.units ?? 0,
    totalSales: row?.sales ?? 0,
    totalCost: row?.cost ?? 0,
    profit: row?.profit ?? 0,
    unitsWithEstimatedCost: summary.estimatedUnits,
  };
}
