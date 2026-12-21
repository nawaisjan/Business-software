import { afterEach, expect } from "vitest";
import { wrongStockTotals } from "./create-test-db";

/** After every test: whatever it did to stock, the ready totals (stock_totals) match the ledger. */
afterEach(async () => {
  expect(await wrongStockTotals(), "stock_totals must match stock_ledger").toEqual([]);
});
